import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import path from 'node:path';
import {
  getFfmpegInfo,
  remuxClipWithFfmpeg,
  type RemuxClipRequest,
} from './ffmpeg';
import {
  loadStreamConfig,
  saveStreamConfig,
  backupStreamConfig,
  restoreStreamConfig,
  startYouTubeLivestream,
  stopYouTubeLivestream,
  writeStreamFrame,
  setStreamStatusListener,
  type StreamConfig,
} from './streaming';
import {
  cancelPendingOAuth,
  refreshGoogleAccessToken,
  startDesktopOAuthFlow,
  type DesktopOAuthRequest,
} from './oauth';

const DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL;
const APP_ROOT = path.resolve(__dirname, '..');
const ICON_PATH = path.join(APP_ROOT, 'electron', 'assets', 'icon.png');

let mainWindow: BrowserWindow | null = null;

function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 760,
    minWidth: 420,
    minHeight: 620,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#6ab5ff',
    title: 'Sky Obby Parkour',
    icon: ICON_PATH,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (DEV_SERVER_URL && targetUrl.startsWith(DEV_SERVER_URL)) {
      return;
    }
    if (targetUrl.startsWith('file://')) {
      return;
    }
    event.preventDefault();
    if (isSafeExternalUrl(targetUrl)) {
      void shell.openExternal(targetUrl);
    }
  });

  win.webContents.on('before-input-event', (event, input) => {
    if (
      input.type === 'keyDown' &&
      (input.key === 'F11' || (input.alt && input.key === 'Enter'))
    ) {
      event.preventDefault();
      win.setFullScreen(!win.isFullScreen());
    }
  });

  if (DEV_SERVER_URL) {
    void win.loadURL(DEV_SERVER_URL);
  } else {
    void win.loadFile(path.join(APP_ROOT, 'dist', 'index.html'));
  }

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  return win;
}

function registerIpcHandlers(): void {
  ipcMain.handle('desktop:get-info', () => ({
    platform: process.platform,
    arch: process.arch,
    electronVersion: process.versions.electron,
    nodeVersion: process.versions.node,
    appVersion: app.getVersion(),
    isPackaged: app.isPackaged,
  }));

  ipcMain.handle('ffmpeg:get-status', () =>
    getFfmpegInfo(process.resourcesPath, APP_ROOT)
  );

  ipcMain.handle('ffmpeg:remux-clip', (_event, req: RemuxClipRequest) =>
    remuxClipWithFfmpeg(req, process.resourcesPath, APP_ROOT)
  );

  ipcMain.handle('stream:load-config', () => loadStreamConfig());
  ipcMain.handle('stream:save-config', (_event, cfg: StreamConfig) => saveStreamConfig(cfg));
  ipcMain.handle('stream:start', (_event, cfg: StreamConfig) => {
    saveStreamConfig(cfg);
    return startYouTubeLivestream(cfg, process.resourcesPath, APP_ROOT);
  });
  ipcMain.handle('stream:stop', () => stopYouTubeLivestream());
  ipcMain.handle('stream:write-frame', (_event, frameBytes: Uint8Array) =>
    writeStreamFrame(frameBytes),
  );
  setStreamStatusListener((status) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('stream:status', status);
    }
  });

  ipcMain.handle('oauth:start-desktop', async (_event, req: DesktopOAuthRequest) => {
    const result = await startDesktopOAuthFlow(req, async (url) => {
      await shell.openExternal(url);
    });
    if (result.ok && result.refreshToken) {
      const current = loadStreamConfig();
      saveStreamConfig({
        ...current,
        oauthClientId: req.clientId.trim(),
        oauthClientSecret: req.clientSecret.trim(),
        oauthRefreshToken: result.refreshToken,
      });
    }
    return result;
  });

  ipcMain.handle(
    'oauth:refresh-token',
    (_event, req: { clientId: string; clientSecret: string; refreshToken: string }) =>
      refreshGoogleAccessToken(req),
  );

  ipcMain.handle('app:open-external', async (_event, url: string) => {
    if (!isSafeExternalUrl(url)) return false;
    await shell.openExternal(url);
    return true;
  });

  ipcMain.handle('stream:backup-config', async () => {
    const res = await dialog.showSaveDialog({
      title: 'Backup Stream Configuration',
      defaultPath: 'sky_obby_config_backup.json',
      filters: [{ name: 'JSON Files', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return { ok: false, message: 'Canceled' };
    const success = backupStreamConfig(res.filePath);
    return { ok: success, message: success ? 'Backup saved successfully.' : 'Failed to save backup.' };
  });

  ipcMain.handle('stream:restore-config', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Restore Stream Configuration',
      filters: [{ name: 'JSON Files', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths.length) return { ok: false, message: 'Canceled', config: null };
    const success = restoreStreamConfig(res.filePaths[0]);
    const config = loadStreamConfig();
    return { ok: success, message: success ? 'Configuration restored successfully.' : 'Failed to restore.', config };
  });

  ipcMain.handle('stream:select-bgm', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Choose Background Music (.mp3)',
      filters: [{ name: 'Audio Files', extensions: ['mp3', 'wav', 'ogg', 'm4a'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths.length) {
      return { ok: false, message: 'Canceled' };
    }
    const filePath = res.filePaths[0];
    const fileName = path.basename(filePath);
    const current = loadStreamConfig();
    saveStreamConfig({
      ...current,
      customBgmPath: filePath,
      customBgmName: fileName,
      audioEnabled: true,
    });
    return { ok: true, path: filePath, name: fileName, message: `Selected BGM: ${fileName}` };
  });

  ipcMain.handle('app:toggle-fullscreen', () => {
    if (!mainWindow) return false;
    const next = !mainWindow.isFullScreen();
    mainWindow.setFullScreen(next);
    return next;
  });

  ipcMain.handle('app:quit', () => {
    stopYouTubeLivestream();
    app.quit();
  });
}

// Keep app name consistent on Linux/Zorin OS dock and WM_CLASS matching
app.setName('Sky Obby Parkour');

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    registerIpcHandlers();
    mainWindow = createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        mainWindow = createMainWindow();
      }
    });
  });

  app.on('before-quit', () => {
    cancelPendingOAuth();
    stopYouTubeLivestream();
  });

  app.on('window-all-closed', () => {
    cancelPendingOAuth();
    stopYouTubeLivestream();
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
