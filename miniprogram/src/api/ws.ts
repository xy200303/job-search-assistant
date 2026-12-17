import { HUB_BASE_URL } from './client';

export interface MpRealtimeFrame {
  channel: string;
  trace_id: string;
  stream_id: string;
  session_id: string;
  sequence_number: number;
  type: string;
  delta?: string;
}

// Sole WSS gateway for WeChat Mini Program (direct wx.connectSocket elsewhere is blocked by CI lint).
export class MpRealtimeSocket {
  private task: WechatMiniprogram.SocketTask | null = null;
  private batchBuffer = '';
  private flushTimer: number | null = null;

  connect(
    token: string,
    onBatchedDelta: (mergedDelta: string) => void,
    onEvent?: (frame: MpRealtimeFrame) => void,
  ): void {
    this.close();
    const wsUrl = HUB_BASE_URL.replace(/^http/, 'ws') + '/v1/realtime/ws';
    const socket = wx.connectSocket({
      url: wsUrl,
      header: { Authorization: `Bearer ${token}` },
    });
    this.task = socket;

    socket.onMessage((msg) => {
      if (typeof msg.data !== 'string') return;
      try {
        const frame = JSON.parse(msg.data) as MpRealtimeFrame;
        if (frame.type === 'response.output_text.delta' && frame.delta) {
          // Enforce 40ms frame coalescing window before triggering page path-scoped setData
          this.batchBuffer += frame.delta;
          if (this.flushTimer === null) {
            this.flushTimer = setTimeout(() => {
              const out = this.batchBuffer;
              this.batchBuffer = '';
              this.flushTimer = null;
              if (out) onBatchedDelta(out);
            }, 40) as unknown as number;
          }
        } else if (onEvent) {
          onEvent(frame);
        }
      } catch {
        // ignore malformed frame
      }
    });
  }

  close(): void {
    if (this.flushTimer !== null) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    this.batchBuffer = '';
    if (this.task) {
      this.task.close({});
      this.task = null;
    }
  }
}
