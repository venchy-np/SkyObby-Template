import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { getFfmpegInfo, resolveFfmpegBinary } from './ffmpeg';

let electronApp: any = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const electron = require('electron');
  electronApp = electron.app;
} catch {
  // Fallback for non-Electron test runner execution
}

export type StreamAspectRatio = '16:9' | '9:16' | '1:1';
export type StreamResolution = '1280x720' | '1920x1080' | '854x480';

export interface StreamStatusEvent {
  active: boolean;
  message: string;
  pid?: number;
  level?: 'info' | 'error' | 'log';
  framesSent?: number;
  bytesSent?: number;
  kbps?: number;
}

export interface StreamConfig {
  ffmpegPath: string;
  youtubeRtmpUrl: string;
  youtubeStreamKey: string;
  channelId?: string;
  videoId?: string;
  liveChatId?: string;
  youtubeApiKey?: string;
  oauthClientId?: string;
  oauthClientSecret?: string;
  oauthRefreshToken?: string;
  resolution: StreamResolution;
  aspectRatio?: StreamAspectRatio;
  fps: number;
  videoBitrateKbps: number;
  audioBitrateKbps: number;
  cpuPreset?: 'ultrafast' | 'superfast' | 'veryfast';
  captureSource?: 'gamewindow' | 'testsrc' | 'desktop';
  gameVolume: number;
  eventCooldownSeconds?: number;
  tntEnabled?: boolean;
  meteorEnabled?: boolean;
  speedBoostEnabled?: boolean;
  droneAttackEnabled: boolean;
  hoverBoardEnabled: boolean;
  jumpBoostEnabled?: boolean;
  shieldEnabled?: boolean;
  flyEnabled?: boolean;
  jumpBoostMultiplier: number;
}

export const DEFAULT_STREAM_CONFIG: StreamConfig = {
  ffmpegPath: '',
  youtubeRtmpUrl: 'rtmp://a.rtmp.youtube.com/live2',
  youtubeStreamKey: '',
  channelId: '',
  videoId: '',
  liveChatId: '',
  youtubeApiKey: '',
  oauthClientId: '',
  oauthClientSecret: '',
  oauthRefreshToken: '',
  resolution: '1280x720',
  aspectRatio: '9:16',
  fps: 30,
  videoBitrateKbps: 3500,
  audioBitrateKbps: 128,
  cpuPreset: 'ultrafast',
  captureSource: 'gamewindow',
  gameVolume: 80,
  eventCooldownSeconds: 3,
  tntEnabled: true,
  meteorEnabled: true,
  speedBoostEnabled: true,
  droneAttackEnabled: true,
  hoverBoardEnabled: true,
  jumpBoostEnabled: true,
  shieldEnabled: true,
  flyEnabled: true,
  jumpBoostMultiplier: 1.75,
};

const MAX_STDIN_BACKPRESSURE_BYTES = 1024 * 1024;

let activeStreamProcess: ChildProcess | null = null;
let streamStatusCallback: ((status: StreamStatusEvent) => void) | null = null;
let framesSent = 0;
let bytesSent = 0;
let lastStatsMs = 0;
let lastStatsBytes = 0;
let statsInterval: ReturnType<typeof setInterval> | null = null;

export function setStreamStatusListener(cb: (status: StreamStatusEvent) => void): void {
  streamStatusCallback = cb;
}

function emitStatus(status: StreamStatusEvent): void {
  streamStatusCallback?.(status);
}

export function isStreamRunning(): boolean {
  return activeStreamProcess !== null && !activeStreamProcess.killed;
}

export function sanitizeStreamText(text: string, streamKey?: string): string {
  const key = streamKey?.trim();
  if (!key || key.length < 4) return text;
  return text.split(key).join('****');
}

export function parseFfmpegMajorVersion(versionText?: string | null): number {
  if (!versionText) return 6;
  const match = versionText.match(/(\d+)\./);
  return match ? Number(match[1]) : 6;
}

function getConfigFilePath(): string {
  const userData = electronApp ? electronApp.getPath('userData') : process.cwd();
  return path.join(userData, 'sky_obby_stream_config.json');
}

export function getOutputDimensions(
  resolution: StreamResolution,
  aspectRatio: StreamAspectRatio = '16:9',
): { width: number; height: number } {
  const [longStr, shortStr] = resolution.split('x');
  const longSide = Math.max(Number(longStr) || 1280, Number(shortStr) || 720);
  const shortSide = Math.min(Number(longStr) || 1280, Number(shortStr) || 720);
  const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);

  if (aspectRatio === '9:16') {
    return { width: even(shortSide), height: even(longSide) };
  }
  if (aspectRatio === '1:1') {
    return { width: even(shortSide), height: even(shortSide) };
  }
  return { width: even(longSide), height: even(shortSide) };
}

export function buildRtmpTarget(rtmpUrl: string, streamKey: string): string {
  const base = rtmpUrl.trim().replace(/\/+$/, '');
  const key = streamKey.trim();
  return `${base}/${key}`;
}

export function buildFfmpegStreamArgs(
  config: StreamConfig,
  rtmpTarget: string,
  ffmpegMajorVersion = 6,
): string[] {
  const { width, height } = getOutputDimensions(config.resolution, config.aspectRatio || '16:9');
  const fps = Math.max(15, Math.min(60, Number(config.fps) || 30));
  const videoBitrate = Math.max(1000, Math.min(15000, Number(config.videoBitrateKbps) || 3500));
  const audioBitrate = Math.max(64, Math.min(320, Number(config.audioBitrateKbps) || 128));
  const preset = config.cpuPreset || 'ultrafast';
  const usePipe = config.captureSource !== 'testsrc';
  const cfrFlags = ffmpegMajorVersion >= 6 ? ['-fps_mode', 'cfr'] : ['-vsync', 'cfr'];

  const videoInputArgs = usePipe
    ? [
        '-thread_queue_size',
        '64',
        '-f',
        'image2pipe',
        '-probesize',
        '32k',
        '-analyzeduration',
        '0',
        '-use_wallclock_as_timestamps',
        '1',
        '-vcodec',
        'mjpeg',
        '-framerate',
        String(fps),
        '-i',
        'pipe:0',
      ]
    : [
        '-re',
        '-thread_queue_size',
        '64',
        '-f',
        'lavfi',
        '-i',
        `testsrc=size=${width}x${height}:rate=${fps}`,
      ];

  return [
    '-y',
    '-hide_banner',
    '-loglevel',
    'warning',
    ...videoInputArgs,
    '-re',
    '-thread_queue_size',
    '64',
    '-f',
    'lavfi',
    '-i',
    'anullsrc=channel_layout=stereo:sample_rate=44100',
    '-map',
    '0:v:0',
    '-map',
    '1:a:0',
    '-vf',
    usePipe ? `setpts=PTS-STARTPTS,scale=${width}:${height},format=yuv420p` : `scale=${width}:${height},format=yuv420p`,
    ...cfrFlags,
    '-r',
    String(fps),
    '-c:v',
    'libx264',
    '-preset',
    preset,
    '-tune',
    'zerolatency',
    '-b:v',
    `${videoBitrate}k`,
    '-maxrate',
    `${Math.round(videoBitrate * 1.2)}k`,
    '-bufsize',
    `${videoBitrate * 2}k`,
    '-pix_fmt',
    'yuv420p',
    '-g',
    String(fps * 2),
    '-keyint_min',
    String(fps * 2),
    '-sc_threshold',
    '0',
    '-c:a',
    'aac',
    '-b:a',
    `${audioBitrate}k`,
    '-ar',
    '44100',
    '-flush_packets',
    '1',
    '-flvflags',
    'no_duration_filesize',
    '-f',
    'flv',
    rtmpTarget,
  ];
}

export function loadStreamConfig(): StreamConfig {
  try {
    const file = getConfigFilePath();
    if (fs.existsSync(file)) {
      const raw = fs.readFileSync(file, 'utf8');
      const parsed = JSON.parse(raw);
      return { ...DEFAULT_STREAM_CONFIG, ...parsed };
    }
  } catch (err) {
    console.error('Failed to load stream config:', err);
  }
  return { ...DEFAULT_STREAM_CONFIG };
}

export function saveStreamConfig(config: StreamConfig): boolean {
  try {
    const file = getConfigFilePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(config, null, 2), 'utf8');
    return true;
  } catch (err) {
    console.error('Failed to save stream config:', err);
    return false;
  }
}

export function backupStreamConfig(targetPath: string): boolean {
  try {
    const config = loadStreamConfig();
    fs.writeFileSync(targetPath, JSON.stringify(config, null, 2), 'utf8');
    return true;
  } catch (err) {
    console.error('Failed to backup config:', err);
    return false;
  }
}

export function restoreStreamConfig(sourcePath: string): boolean {
  try {
    if (!fs.existsSync(sourcePath)) return false;
    const raw = fs.readFileSync(sourcePath, 'utf8');
    const parsed = JSON.parse(raw);
    const valid = { ...DEFAULT_STREAM_CONFIG, ...parsed };
    saveStreamConfig(valid);
    return true;
  } catch (err) {
    console.error('Failed to restore config:', err);
    return false;
  }
}

export function writeStreamFrame(frameBytes: Uint8Array): boolean {
  const proc = activeStreamProcess;
  if (!proc || !proc.stdin || proc.stdin.destroyed || !proc.stdin.writable) {
    return false;
  }
  // Drop stale frames if FFmpeg encoder falls behind to keep RAM usage flat
  if (proc.stdin.writableLength > MAX_STDIN_BACKPRESSURE_BYTES) {
    return false;
  }
  try {
    const buf = Buffer.from(frameBytes);
    if (buf.length < 100) return false;
    proc.stdin.write(buf);
    framesSent += 1;
    bytesSent += buf.length;
    return true;
  } catch {
    return false;
  }
}

function clearStatsTimer(): void {
  if (statsInterval) {
    clearInterval(statsInterval);
    statsInterval = null;
  }
}

export async function startYouTubeLivestream(
  config: StreamConfig,
  resourcesPath?: string,
  appRootDir?: string,
): Promise<{ ok: boolean; message: string }> {
  if (activeStreamProcess) {
    return { ok: true, message: 'Livestream is already running.' };
  }

  const resolved = resolveFfmpegBinary(resourcesPath, appRootDir);
  const ffmpegBin = config.ffmpegPath.trim() || resolved.binaryPath;

  if (!ffmpegBin || !fs.existsSync(ffmpegBin)) {
    return {
      ok: false,
      message: 'FFmpeg binary not found. Leave Custom FFmpeg Path empty to use the bundled binary or install FFmpeg.',
    };
  }

  if (!config.youtubeRtmpUrl.trim().startsWith('rtmp')) {
    return { ok: false, message: 'RTMP URL must start with rtmp:// or rtmps://.' };
  }

  if (!config.youtubeStreamKey.trim()) {
    return { ok: false, message: 'YouTube Stream Key is required.' };
  }

  let majorVersion = 6;
  try {
    const info = await getFfmpegInfo(resourcesPath, appRootDir);
    majorVersion = parseFfmpegMajorVersion(info.version);
  } catch {}

  const rtmpTarget = buildRtmpTarget(config.youtubeRtmpUrl, config.youtubeStreamKey);
  const args = buildFfmpegStreamArgs(config, rtmpTarget, majorVersion);
  const usePipe = config.captureSource !== 'testsrc';
  const dims = getOutputDimensions(config.resolution, config.aspectRatio || '16:9');
  let lastErrorLine = '';
  let stoppedByUser = false;
  framesSent = 0;
  bytesSent = 0;
  lastStatsMs = Date.now();
  lastStatsBytes = 0;

  try {
    const child = spawn(ffmpegBin, args, {
      stdio: [usePipe ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    activeStreamProcess = child;

    clearStatsTimer();
    statsInterval = setInterval(() => {
      if (activeStreamProcess !== child) return;
      const now = Date.now();
      const dtSec = Math.max(0.5, (now - lastStatsMs) / 1000);
      const deltaBytes = bytesSent - lastStatsBytes;
      const kbps = Math.round((deltaBytes * 8) / 1000 / dtSec);
      lastStatsMs = now;
      lastStatsBytes = bytesSent;
      if (usePipe) {
        emitStatus({
          active: true,
          level: 'log',
          pid: child.pid,
          framesSent,
          bytesSent,
          kbps,
          message:
            framesSent === 0
              ? 'Waiting for game frames from offscreen canvas...'
              : `Sending ${framesSent} frames (${Math.round(bytesSent / 1024)} KB total, ~${kbps} kbps input)`,
        });
      }
    }, 2500);
    statsInterval.unref?.();

    child.stdin?.on('error', (err) => {
      const safe = sanitizeStreamText(err.message, config.youtubeStreamKey);
      if (!stoppedByUser) {
        emitStatus({ active: true, level: 'log', message: `Video pipe notice: ${safe}` });
      }
    });

    emitStatus({
      active: true,
      level: 'info',
      message: `Streaming ${dims.width}x${dims.height} @ ${config.fps}fps (${config.cpuPreset || 'ultrafast'})`,
      pid: child.pid,
      framesSent: 0,
      bytesSent: 0,
    });

    child.stdout?.on('data', (chunk) => {
      const text = sanitizeStreamText(String(chunk).trim(), config.youtubeStreamKey);
      if (text) console.log(`[FFmpeg stdout]: ${text}`);
    });

    child.stderr?.on('data', (chunk) => {
      const text = sanitizeStreamText(String(chunk).trim(), config.youtubeStreamKey);
      if (!text) return;
      const lines = text.split(/\r?\n/).filter(Boolean);
      const latest = lines[lines.length - 1] || text;
      lastErrorLine = latest;
      console.log(`[FFmpeg stderr]: ${text}`);
      emitStatus({ active: activeStreamProcess === child, level: 'log', message: `FFmpeg: ${latest}` });
    });

    child.on('error', (err) => {
      clearStatsTimer();
      const safe = sanitizeStreamText(err.message, config.youtubeStreamKey);
      console.error('FFmpeg process error:', safe);
      if (activeStreamProcess === child) activeStreamProcess = null;
      emitStatus({ active: false, level: 'error', message: `FFmpeg error: ${safe}` });
    });

    child.on('close', (code, signal) => {
      clearStatsTimer();
      console.log(`FFmpeg process exited with code=${code} signal=${signal} framesSent=${framesSent}`);
      if (activeStreamProcess === child) activeStreamProcess = null;
      if (stoppedByUser) {
        emitStatus({
          active: false,
          level: 'info',
          message: `Stream stopped (${framesSent} frames sent).`,
        });
      } else if (code === 0) {
        emitStatus({
          active: false,
          level: 'info',
          message: `Stream exited (code 0, ${framesSent} frames sent).${lastErrorLine ? ` Last: ${lastErrorLine}` : ''}`,
        });
      } else {
        const detail = lastErrorLine ? ` — ${lastErrorLine}` : signal ? ` (signal ${signal})` : '';
        emitStatus({
          active: false,
          level: 'error',
          message: `FFmpeg exited (code ${code ?? 'null'}, ${framesSent} frames sent)${detail}`,
        });
      }
    });

    (child as any).__markUserStopped = () => {
      stoppedByUser = true;
    };

    return {
      ok: true,
      message: `Livestream started: ${dims.width}x${dims.height} @ ${config.fps}fps (PID ${child.pid}).`,
    };
  } catch (err: any) {
    clearStatsTimer();
    activeStreamProcess = null;
    return {
      ok: false,
      message: sanitizeStreamText(err?.message || 'Failed to start FFmpeg encoder.', config.youtubeStreamKey),
    };
  }
}

export function stopYouTubeLivestream(): { ok: boolean; message: string } {
  clearStatsTimer();
  if (!activeStreamProcess) {
    return { ok: true, message: 'No active livestream is running.' };
  }
  try {
    const proc = activeStreamProcess;
    activeStreamProcess = null;
    if (typeof (proc as any).__markUserStopped === 'function') {
      (proc as any).__markUserStopped();
    }
    try {
      proc.stdin?.end();
    } catch {}
    proc.kill('SIGTERM');
    const forceKillTimer = setTimeout(() => {
      try {
        if (!proc.killed) proc.kill('SIGKILL');
      } catch {}
    }, 2500);
    forceKillTimer.unref?.();
    emitStatus({ active: false, level: 'info', message: `Livestream stopped (${framesSent} frames sent).` });
    return { ok: true, message: 'Livestream stopped successfully.' };
  } catch (err: any) {
    activeStreamProcess = null;
    return { ok: false, message: err?.message || 'Failed to stop stream.' };
  }
}
