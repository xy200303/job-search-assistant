import { join } from 'node:path';
import WebSocket from 'ws';
import type { DesktopBridgeInvokeFrame } from '../../shared/protocol';
import type { BridgeConnectionState } from '../../shared/types';
import type { GuardService } from './GuardService';
import { extractDocumentText } from './tools/docBatch';
import { listAllowedDirectoryEntries } from './tools/fsTools';

// Reverse Local Tool Executor client over WSS (no local LLM, no local Agent loop).
export class BridgeService {
  private ws: WebSocket | null = null;
  private state: BridgeConnectionState = 'offline';
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private lastUrl = '';
  private lastToken = '';

  constructor(private readonly guard: GuardService) {}

  getState(): BridgeConnectionState {
    return this.state;
  }

  togglePause(): BridgeConnectionState {
    if (this.state === 'paused') {
      this.state = this.ws?.readyState === WebSocket.OPEN ? 'online' : 'offline';
    } else {
      this.state = 'paused';
    }
    return this.state;
  }

  connect(wssUrl: string, accessToken: string): void {
    this.lastUrl = wssUrl;
    this.lastToken = accessToken;
    this.clearReconnect();
    if (this.ws) {
      this.ws.removeAllListeners();
      this.ws.close();
      this.ws = null;
    }

    const socket = new WebSocket(wssUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    this.ws = socket;

    socket.on('open', () => {
      if (this.state !== 'paused') this.state = 'online';
    });

    socket.on('close', () => {
      this.ws = null;
      if (this.state !== 'paused') {
        this.state = 'offline';
        this.scheduleReconnect();
      }
    });

    socket.on('error', () => {
      // Handled by close event + exponential backoff
    });

    socket.on('message', (raw) => {
      if (this.state === 'paused') return;
      try {
        const frame = JSON.parse(String(raw)) as DesktopBridgeInvokeFrame;
        void this.handleInvoke(frame);
      } catch {
        // Ignore malformed frame
      }
    });
  }

  disconnect(): void {
    this.lastUrl = '';
    this.lastToken = '';
    this.clearReconnect();
    if (this.ws) {
      this.ws.removeAllListeners();
      this.ws.close();
      this.ws = null;
    }
    if (this.state !== 'paused') this.state = 'offline';
  }

  private scheduleReconnect(): void {
    if (!this.lastUrl || !this.lastToken || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.lastUrl && this.lastToken && this.state !== 'paused') {
        this.connect(this.lastUrl, this.lastToken);
      }
    }, 5000);
  }

  private clearReconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private async handleInvoke(frame: DesktopBridgeInvokeFrame): Promise<void> {
    const startMs = Date.now();
    try {
      if (frame.tool_name.startsWith('pc_write_')) {
        this.guard.assertWriteConfirmed(frame.confirm_ticket_id);
      }

      let output: Record<string, unknown>;
      switch (frame.tool_name) {
        case 'pc_list_dir': {
          const dirPath = String(frame.arguments.dir_path ?? '');
          const entries = listAllowedDirectoryEntries(this.guard, dirPath);
          output = { count: entries.length, entries: entries.slice(0, 200) };
          break;
        }
        case 'pc_extract_doc': {
          const targetPath = String(frame.arguments.file_path ?? '');
          const text = await extractDocumentText(this.guard, targetPath);
          output = { char_count: text.length, summary: text.slice(0, 4000) };
          break;
        }
        case 'pc_batch_extract_docs': {
          const dirPath = String(frame.arguments.dir_path ?? '');
          const entries = listAllowedDirectoryEntries(this.guard, dirPath).slice(0, 50);
          const summaries: Array<{ file: string; excerpt: string }> = [];
          for (const name of entries) {
            try {
              const text = await extractDocumentText(this.guard, join(dirPath, name));
              summaries.push({ file: name, excerpt: text.slice(0, 300) });
            } catch {
              // Skip unreadable/unsupported binary files safely
            }
          }
          output = { scanned_files: entries.length, extracted_count: summaries.length, summaries };
          break;
        }
        default:
          output = { status: 'unsupported_tool', tool_name: frame.tool_name };
      }

      this.sendResult({
        type: 'tool.result',
        trace_id: frame.trace_id,
        call_id: frame.call_id,
        session_id: frame.session_id,
        ok: true,
        duration_ms: Date.now() - startMs,
        result: output,
      });
    } catch (err) {
      this.sendResult({
        type: 'tool.result',
        trace_id: frame.trace_id,
        call_id: frame.call_id,
        session_id: frame.session_id,
        ok: false,
        duration_ms: Date.now() - startMs,
        error: err instanceof Error ? err.message : 'GUARD_DENIED',
      });
    }
  }

  private sendResult(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }
}
