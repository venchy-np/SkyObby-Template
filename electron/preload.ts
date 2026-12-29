import { contextBridge, ipcRenderer } from 'electron';
import type { FfmpegInfo, RemuxClipRequest, RemuxClipResult } from './ffmpeg';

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
  toggleFullscreen: () => Promise<boolean>;
  quit: () => Promise<void>;
}

const desktopAPI: DesktopAPI = {
  getInfo: () => ipcRenderer.invoke('desktop:get-info'),
  getFfmpegStatus: () => ipcRenderer.invoke('ffmpeg:get-status'),
  remuxClip: (req) => ipcRenderer.invoke('ffmpeg:remux-clip', req),
  toggleFullscreen: () => ipcRenderer.invoke('app:toggle-fullscreen'),
  quit: () => ipcRenderer.invoke('app:quit'),
};

contextBridge.exposeInMainWorld('desktopAPI', desktopAPI);
