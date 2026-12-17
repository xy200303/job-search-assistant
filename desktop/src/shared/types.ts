export type SupportedLocale = 'zh-CN' | 'en-US';
export type BridgeConnectionState = 'online' | 'paused' | 'offline';
export type WorkspaceModuleKey = 'projects' | 'assistant' | 'connectors' | 'scheduler' | 'dossier';

export interface DesktopRuntimeStatus {
  version: string;
  locale: SupportedLocale;
  bridgeState: BridgeConnectionState;
  authorizedDirs: string[];
}
