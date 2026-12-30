import { contextBridge, ipcRenderer } from 'electron';
import type { FfmpegInfo, RemuxClipRequest, RemuxClipResult } from './ffmpeg';
import type { StreamConfig, StreamStatusEvent } from './streaming';
import type { DesktopOAuthRequest, DesktopOAuthTokens } from './oauth';

export interface DesktopInfo {
  platform: string;
  arch: string;
  electronVersion: string;
  nodeVersion: string;
  appVersion: string;
  isPackaged: boolean;
}

export interface DesktopAPI {
  getInfo: () => Promise<DesktopInfo>;
  getFfmpegStatus: () => Promise<FfmpegInfo>;
  remuxClip: (req: RemuxClipRequest) => Promise<RemuxClipResult>;
  loadStreamConfig: () => Promise<StreamConfig>;
  saveStreamConfig: (config: StreamConfig) => Promise<boolean>;
  startLivestream: (config: StreamConfig) => Promise<{ ok: boolean; message: string }>;
  stopLivestream: () => Promise<{ ok: boolean; message: string }>;
  writeStreamFrame: (frameBytes: Uint8Array) => Promise<boolean>;
  onStreamStatus: (callback: (status: StreamStatusEvent) => void) => () => void;
  startDesktopOAuth: (req: DesktopOAuthRequest) => Promise<DesktopOAuthTokens>;
  refreshDesktopOAuth: (req: {
    clientId: string;
    clientSecret: string;
    refreshToken: string;
  }) => Promise<DesktopOAuthTokens>;
  backupConfig: () => Promise<{ ok: boolean; message: string }>;
  restoreConfig: () => Promise<{ ok: boolean; message: string; config?: StreamConfig | null }>;
  selectBgmFile: () => Promise<{ ok: boolean; path?: string; name?: string; message?: string }>;
  openExternal: (url: string) => Promise<boolean>;
  toggleFullscreen: () => Promise<boolean>;
  quit: () => Promise<void>;
}

const desktopAPI: DesktopAPI = {
  getInfo: () => ipcRenderer.invoke('desktop:get-info'),
  getFfmpegStatus: () => ipcRenderer.invoke('ffmpeg:get-status'),
  remuxClip: (req) => ipcRenderer.invoke('ffmpeg:remux-clip', req),
  loadStreamConfig: () => ipcRenderer.invoke('stream:load-config'),
  saveStreamConfig: (config) => ipcRenderer.invoke('stream:save-config', config),
  startLivestream: (config) => ipcRenderer.invoke('stream:start', config),
  stopLivestream: () => ipcRenderer.invoke('stream:stop'),
  writeStreamFrame: (frameBytes) => ipcRenderer.invoke('stream:write-frame', frameBytes),
  onStreamStatus: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, status: StreamStatusEvent) => {
      callback(status);
    };
    ipcRenderer.on('stream:status', handler);
    return () => ipcRenderer.removeListener('stream:status', handler);
  },
  startDesktopOAuth: (req) => ipcRenderer.invoke('oauth:start-desktop', req),
  refreshDesktopOAuth: (req) => ipcRenderer.invoke('oauth:refresh-token', req),
  backupConfig: () => ipcRenderer.invoke('stream:backup-config'),
  restoreConfig: () => ipcRenderer.invoke('stream:restore-config'),
  selectBgmFile: () => ipcRenderer.invoke('stream:select-bgm'),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  toggleFullscreen: () => ipcRenderer.invoke('app:toggle-fullscreen'),
  quit: () => ipcRenderer.invoke('app:quit'),
};

contextBridge.exposeInMainWorld('desktopAPI', desktopAPI);
