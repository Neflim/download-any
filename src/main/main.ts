// Proceso principal de Electron: abre la ventana y atiende los pedidos de la interfaz.

import { BrowserWindow, app, clipboard, dialog, ipcMain, shell } from 'electron';
import path from 'node:path';
import type { DownloadConfig, PresetDir, RuntimeState } from '../shared/types.ts';
import { ConfigStore } from './config.ts';
import { type Runtime, bundleDirFor, prepareRuntime } from './runtime.ts';
import { type DownloadHandle, queryVersion, runUpdate, startDownload } from './ytdlp.ts';

const bundleDir = () =>
  bundleDirFor({ isPackaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath() });

// `--check-runtime`: verifica los binarios sin abrir ventana (lo usa el CI).
if (process.argv.includes('--check-runtime')) {
  app.whenReady().then(async () => {
    try {
      const rt = await prepareRuntime(bundleDir(), app.getPath('userData'));
      console.log(`OK: yt-dlp ${rt.ytdlpPath} (v${await queryVersion(rt)})`);
      console.log(`ffmpeg: ${rt.ffmpegPath}`);
      console.log(`ffprobe: ${rt.ffprobePath}`);
      console.log(`qjs: ${rt.qjsPath ?? '(no empaquetado)'}`);
      app.exit(0);
    } catch (err) {
      console.error(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
      app.exit(1);
    }
  });
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  startApp();
}

function startApp(): void {
  let win: BrowserWindow | null = null;
  let store: ConfigStore;
  let runtime: Runtime | null = null;
  let runtimeState: RuntimeState = { status: 'preparing' };
  let download: DownloadHandle | null = null;
  let updating = false;

  const send = (channel: string, payload: unknown) => {
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  };

  async function initRuntime() {
    try {
      runtime = await prepareRuntime(bundleDir(), app.getPath('userData'));
      runtimeState = { status: 'ready', ytdlpVersion: await queryVersion(runtime) };
    } catch (err) {
      runtimeState = { status: 'failed', error: err instanceof Error ? err.message : String(err) };
    }
    send('runtime', runtimeState);
  }

  function createWindow() {
    win = new BrowserWindow({
      width: 900,
      height: 780,
      minWidth: 640,
      minHeight: 520,
      title: 'Download Any',
      backgroundColor: '#0c0e14',
      autoHideMenuBar: true,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    win.once('ready-to-show', () => win?.show());
    // La interfaz es local: no se navega a otras páginas ni se abren ventanas.
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
    win.on('closed', () => {
      win = null;
    });
  }

  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    store = new ConfigStore(app.getPath('userData'), app.getPath('downloads'));

    ipcMain.handle('config:get', () => store.load());
    ipcMain.handle('config:save', (_e, config: DownloadConfig) => store.save(config));
    ipcMain.handle('runtime:get', () => runtimeState);

    ipcMain.handle('download:start', (_e, url: string, config: DownloadConfig) => {
      if (download || updating) return;
      if (!runtime) {
        send('download', {
          type: 'finished',
          success: false,
          message:
            runtimeState.status === 'failed'
              ? runtimeState.error
              : 'Esperá un momento, la aplicación se está iniciando...',
        });
        return;
      }
      const clean = store.sanitize(config);
      store.save(clean);
      const handle = startDownload(runtime, url, clean, (ev) => send('download', ev));
      download = handle;
      handle.done.finally(() => {
        if (download === handle) download = null;
      });
    });

    ipcMain.handle('download:cancel', () => download?.cancel());

    ipcMain.handle('ytdlp:update', async () => {
      if (!runtime || download || updating) return;
      updating = true;
      try {
        await runUpdate(runtime, (ev) => {
          if (ev.type === 'finished' && ev.version && runtimeState.status === 'ready') {
            runtimeState = { status: 'ready', ytdlpVersion: ev.version };
            send('runtime', runtimeState);
          }
          send('update', ev);
        });
      } finally {
        updating = false;
      }
    });

    ipcMain.handle('dir:preset', (_e, which: PresetDir) => {
      const name = which === 'videos' ? 'videos' : which === 'music' ? 'music' : 'downloads';
      return app.getPath(name);
    });
    ipcMain.handle('dir:choose', async (_e, current: string) => {
      if (!win) return null;
      const res = await dialog.showOpenDialog(win, {
        title: 'Elegí dónde guardar las descargas',
        defaultPath: current || app.getPath('downloads'),
        properties: ['openDirectory', 'createDirectory'],
      });
      return res.canceled ? null : (res.filePaths[0] ?? null);
    });
    ipcMain.handle('dir:open', (_e, dir: string) => shell.openPath(dir));
    ipcMain.handle('clipboard:read', () => clipboard.readText());
    ipcMain.handle('clipboard:write', (_e, text: string) => clipboard.writeText(text));

    createWindow();
    initRuntime();
  });

  app.on('before-quit', () => download?.cancel());
  app.on('window-all-closed', () => app.quit());
}
