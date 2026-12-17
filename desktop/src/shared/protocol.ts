// Shared TypeScript contracts aligned with contracts/schemas/*.schema.json

export interface ClientRealtimeItem {
  id: string;
  type: string;
  source_kind?: 'remote_mcp' | 'desktop_local' | 'cloud_builtin';
  source_label?: string;
  name?: string;
  title?: string;
}

export interface ClientRealtimeFrame {
  channel: 'agent' | 'event' | 'system';
  trace_id: string;
  stream_id: string;
  session_id: string;
  sequence_number: number;
  type: string;
  delta?: string;
  item?: ClientRealtimeFrameItemAlias;
}

type ClientRealtimeFrameItemAlias = ClientRealtimeItem;

export interface DesktopBridgeInvokeFrame {
  type: 'tool.invoke';
  trace_id: string;
  call_id: string;
  session_id: string;
  tool_name: string;
  arguments: Record<string, unknown>;
  confirm_ticket_id: string | null;
  timeout_ms: number;
}
