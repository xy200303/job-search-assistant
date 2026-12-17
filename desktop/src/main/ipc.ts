import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { IPC_CHANNELS } from '../shared/ipc-channels';
import type { DesktopRuntimeStatus, SupportedLocale } from '../shared/types';
import { getMainLocale, setMainLocale } from './i18n';
import type { BridgeService } from './services/BridgeService';
import type { GuardService } from './services/GuardService';

export function registerMainIpcHandlers(guard: GuardService, bridge: BridgeService): void {
  ipcMain.handle(IPC_CHANNELS.APP_GET_STATUS, (): DesktopRuntimeStatus => ({
    version: app.getVersion(),
    locale: getMainLocale(),
    bridgeState: bridge.getState(),
    authorizedDirs: guard.getAllowedDirs(),
  }));

  ipcMain.handle(IPC_CHANNELS.APP_SET_LOCALE, (_event, locale: SupportedLocale): SupportedLocale => {
    setMainLocale(locale);
    return getMainLocale();
  });

  ipcMain.handle(IPC_CHANNELS.GUARD_LIST_DIRS, (): string[] => guard.getAllowedDirs());

  ipcMain.handle(IPC_CHANNELS.GUARD_SELECT_DIR, async (event): Promise<string | null> => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const result = win
      ? await dialog.showOpenDialog(win, { properties: ['openDirectory'] })
      : await dialog.showOpenDialog({ properties: ['openDirectory'] });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return guard.authorizeDir(result.filePaths[0]);
  });

  ipcMain.handle(IPC_CHANNELS.BRIDGE_TOGGLE_PAUSE, () => bridge.togglePause());
}
