export interface DesktopInfo {
  platform: string;
  arch: string;
  electronVersion: string;
  nodeVersion: string;
  appVersion: string;
  isPackaged: boolean;
}

export interface DesktopFfmpegInfo {
  available: boolean;
  source: 'bundled' | 'system' | 'missing';
  binaryPath: string | null;
  version: string | null;
}

export interface DesktopRemuxClipRequest {
  inputPath: string;
  outputPath: string;
  preset?: 'copy' | 'h264-shorts';
}

export interface DesktopRemuxClipResult {
  ok: boolean;
  outputPath: string;
  error?: string;
}

export interface DesktopAPI {
  getInfo: () => Promise<DesktopInfo>;
  getFfmpegStatus: () => Promise<DesktopFfmpegInfo>;
  remuxClip: (req: DesktopRemuxClipRequest) => Promise<DesktopRemuxClipResult>;
  toggleFullscreen: () => Promise<boolean>;
  quit: () => Promise<void>;
}

declare global {
  interface Window {
    desktopAPI?: DesktopAPI;
  }
}

export {};
