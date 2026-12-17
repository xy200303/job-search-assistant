import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS } from '../shared/ipc-channels';
import type { BridgeConnectionState, DesktopRuntimeStatus, SupportedLocale } from '../shared/types';

export interface DesktopBridgeApi {
  getStatus: () => Promise<DesktopRuntimeStatus>;
  setLocale: (locale: SupportedLocale) => Promise<SupportedLocale>;
  listAllowedDirs: () => Promise<string[]>;
  selectDirectory: () => Promise<string | null>;
  toggleBridgePause: () => Promise<BridgeConnectionState>;
}

const api: DesktopBridgeApi = {
  getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_STATUS),
  setLocale: (locale) => ipcRenderer.invoke(IPC_CHANNELS.APP_SET_LOCALE, locale),
  listAllowedDirs: () => ipcRenderer.invoke(IPC_CHANNELS.GUARD_LIST_DIRS),
  selectDirectory: () => ipcRenderer.invoke(IPC_CHANNELS.GUARD_SELECT_DIR),
  toggleBridgePause: () => ipcRenderer.invoke(IPC_CHANNELS.BRIDGE_TOGGLE_PAUSE),
};

// Strictly expose typed IPC methods only; zero Node/Electron primitives leaked to renderer.
contextBridge.exposeInMainWorld('api', api);
