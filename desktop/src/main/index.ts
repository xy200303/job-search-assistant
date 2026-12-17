import { join } from 'node:path';
import { app, BrowserWindow, shell } from 'electron';
import { registerMainIpcHandlers } from './ipc';
import { BridgeService } from './services/BridgeService';
import { GuardService } from './services/GuardService';
import { StorageService } from './services/StorageService';
import { buildWindowChromeOptions } from './window-chrome';

let mainWindow: BrowserWindow | null = null;
let storage: StorageService | null = null;

function createWindow(): void {
  const preloadPath = join(__dirname, '../preload/index.js');
  const win = new BrowserWindow(buildWindowChromeOptions(preloadPath));
  mainWindow = win;

  win.on('ready-to-show', () => {
    win.show();
  });

  // Security hardening: block arbitrary navigation and external popups inside sandboxed renderer.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://127.0.0.1')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, navigationUrl) => {
    const devUrl = process.env.ELECTRON_RENDERER_URL;
    if (devUrl && navigationUrl.startsWith(devUrl)) {
      return;
    }
    event.preventDefault();
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

void app.whenReady().then(() => {
  const guard = new GuardService();
  const bridge = new BridgeService(guard);
  storage = new StorageService(join(app.getPath('userData'), 'aether-local.sqlite'));

  registerMainIpcHandlers(guard, bridge);
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    storage?.close();
    app.quit();
  }
});

export { mainWindow };
