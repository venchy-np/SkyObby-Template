import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export interface FfmpegInfo {
  available: boolean;
  source: 'bundled' | 'system' | 'missing';
  binaryPath: string | null;
  version: string | null;
}

export interface RemuxClipRequest {
  inputPath: string;
  outputPath: string;
  preset?: 'copy' | 'h264-shorts';
}

export interface RemuxClipResult {
  ok: boolean;
  outputPath: string;
  error?: string;
}

const ALLOWED_INPUT_EXTENSIONS = new Set([
  '.webm',
  '.mkv',
  '.mp4',
  '.mov',
  '.avi',
  '.wav',
  '.mp3',
  '.ogg',
]);

const ALLOWED_OUTPUT_EXTENSIONS = new Set([
  '.mp4',
  '.mkv',
  '.webm',
  '.mov',
  '.mp3',
  '.wav',
]);

export function isAllowedMediaExtension(
  filePath: string,
  kind: 'input' | 'output'
): boolean {
  if (!filePath || typeof filePath !== 'string') return false;
  const ext = path.extname(filePath).toLowerCase();
  return kind === 'input'
    ? ALLOWED_INPUT_EXTENSIONS.has(ext)
    : ALLOWED_OUTPUT_EXTENSIONS.has(ext);
}

export function validateRemuxRequest(req: RemuxClipRequest): string | null {
  if (!req || typeof req !== 'object') {
    return 'Invalid remux request payload.';
  }
  if (!path.isAbsolute(req.inputPath) || !path.isAbsolute(req.outputPath)) {
    return 'Input and output paths must be absolute paths.';
  }
  if (req.inputPath.includes('\0') || req.outputPath.includes('\0')) {
    return 'Invalid characters in file path.';
  }
  if (!isAllowedMediaExtension(req.inputPath, 'input')) {
    return 'Unsupported input media extension.';
  }
  if (!isAllowedMediaExtension(req.outputPath, 'output')) {
    return 'Unsupported output media extension.';
  }
  if (req.preset && req.preset !== 'copy' && req.preset !== 'h264-shorts') {
    return 'Unsupported FFmpeg preset.';
  }
  return null;
}

export function buildRemuxArgs(req: RemuxClipRequest): string[] {
  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-i', req.inputPath];

  if (req.preset === 'h264-shorts') {
    args.push(
      '-vf',
      'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920',
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-movflags',
      '+faststart'
    );
  } else {
    args.push('-c', 'copy', '-movflags', '+faststart');
  }

  args.push(req.outputPath);
  return args;
}

export function parseFfmpegVersion(stdout: string): string | null {
  const firstLine = stdout.split(/\r?\n/, 1)[0]?.trim();
  if (!firstLine) return null;
  const match = firstLine.match(/^ffmpeg version\s+([^\s]+)/i);
  return match ? match[1] : firstLine;
}

function isExecutableFile(filePath: string): boolean {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function resolveFfmpegBinary(
  resourcesPath?: string,
  appRootDir?: string,
  options?: { preferSystemOnLinux?: boolean }
): { source: 'bundled' | 'system' | 'missing'; binaryPath: string | null } {
  const binaryName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const preferSystem = options?.preferSystemOnLinux ?? process.platform === 'linux';

  const findBundled = (): { source: 'bundled'; binaryPath: string } | null => {
    const bundledCandidates: string[] = [];
    if (resourcesPath) {
      bundledCandidates.push(path.join(resourcesPath, 'bin', binaryName));
    }
    if (appRootDir) {
      bundledCandidates.push(
        path.join(appRootDir, 'electron', 'resources', 'bin', binaryName)
      );
    }
    for (const candidate of bundledCandidates) {
      if (isExecutableFile(candidate)) {
        return { source: 'bundled', binaryPath: candidate };
      }
    }
    return null;
  };

  const findSystem = (): { source: 'system'; binaryPath: string } | null => {
    const seen = new Set<string>();
    const dirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
    if (process.platform === 'linux') {
      dirs.push('/usr/bin', '/usr/local/bin');
    }
    for (const dir of dirs) {
      const candidate = path.join(dir, binaryName);
      if (seen.has(candidate)) continue;
      seen.add(candidate);
      if (isExecutableFile(candidate)) {
        return { source: 'system', binaryPath: candidate };
      }
    }
    return null;
  };

  if (preferSystem) {
    return findSystem() ?? findBundled() ?? { source: 'missing', binaryPath: null };
  }
  return findBundled() ?? findSystem() ?? { source: 'missing', binaryPath: null };
}

export async function getFfmpegInfo(
  resourcesPath?: string,
  appRootDir?: string
): Promise<FfmpegInfo> {
  const resolved = resolveFfmpegBinary(resourcesPath, appRootDir);
  if (!resolved.binaryPath) {
    return {
      available: false,
      source: 'missing',
      binaryPath: null,
      version: null,
    };
  }

  return new Promise((resolve) => {
    execFile(
      resolved.binaryPath!,
      ['-version'],
      { timeout: 5000, maxBuffer: 64 * 1024 },
      (error, stdout) => {
        if (error) {
          resolve({
            available: false,
            source: 'missing',
            binaryPath: null,
            version: null,
          });
          return;
        }
        resolve({
          available: true,
          source: resolved.source,
          binaryPath: resolved.binaryPath,
          version: parseFfmpegVersion(stdout),
        });
      }
    );
  });
}

export async function remuxClipWithFfmpeg(
  req: RemuxClipRequest,
  resourcesPath?: string,
  appRootDir?: string
): Promise<RemuxClipResult> {
  const validationError = validateRemuxRequest(req);
  if (validationError) {
    return { ok: false, outputPath: req.outputPath, error: validationError };
  }

  if (!fs.existsSync(req.inputPath)) {
    return {
      ok: false,
      outputPath: req.outputPath,
      error: 'Input media file does not exist.',
    };
  }

  const resolved = resolveFfmpegBinary(resourcesPath, appRootDir);
  if (!resolved.binaryPath) {
    return {
      ok: false,
      outputPath: req.outputPath,
      error: 'FFmpeg binary not found. Install ffmpeg or bundle it with the app.',
    };
  }

  const args = buildRemuxArgs(req);

  return new Promise((resolve) => {
    const child = spawn(resolved.binaryPath!, args, {
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });

    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < 4096) {
        stderr += chunk.toString('utf8');
      }
    });

    child.on('error', (err) => {
      resolve({
        ok: false,
        outputPath: req.outputPath,
        error: err.message,
      });
    });

    child.on('close', (code) => {
      if (code === 0) {
        resolve({ ok: true, outputPath: req.outputPath });
      } else {
        resolve({
          ok: false,
          outputPath: req.outputPath,
          error: stderr.trim() || `FFmpeg exited with code ${code}.`,
        });
      }
    });
  });
}
