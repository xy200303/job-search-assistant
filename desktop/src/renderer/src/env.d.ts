/// <reference types="vite/client" />

import type { DesktopBridgeApi } from '../../preload/index';

declare global {
  interface Window {
    api?: DesktopBridgeApi;
  }
}
