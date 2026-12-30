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

export type StreamAspectRatio = '16:9' | '9:16' | '1:1';
export type StreamResolution = '1280x720' | '1920x1080' | '854x480';

export interface StreamStatusEvent {
  active: boolean;
  message: string;
  pid?: number;
  level?: 'info' | 'error' | 'log';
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

export interface DesktopAPI {
  getInfo: () => Promise<DesktopInfo>;
  getFfmpegStatus: () => Promise<DesktopFfmpegInfo>;
  remuxClip: (req: DesktopRemuxClipRequest) => Promise<DesktopRemuxClipResult>;
  loadStreamConfig: () => Promise<StreamConfig>;
  saveStreamConfig: (config: StreamConfig) => Promise<boolean>;
  startLivestream: (config: StreamConfig) => Promise<{ ok: boolean; message: string }>;
  stopLivestream: () => Promise<{ ok: boolean; message: string }>;
  writeStreamFrame: (frameBytes: Uint8Array) => Promise<boolean>;
  onStreamStatus: (callback: (status: StreamStatusEvent) => void) => () => void;
  backupConfig: () => Promise<{ ok: boolean; message: string }>;
  restoreConfig: () => Promise<{ ok: boolean; message: string; config?: StreamConfig | null }>;
  openExternal: (url: string) => Promise<boolean>;
  toggleFullscreen: () => Promise<boolean>;
  quit: () => Promise<void>;
}

declare global {
  interface Window {
    desktopAPI?: DesktopAPI;
  }
}

export {};
