import type { StreamMessage } from '@tooljet/plugins/dist/packages/common/lib';
import { QueryStreamLimits } from './limits';

export interface SseWriter {
  write(chunk: string): void;
  end(): void;
  /** Bytes written but not yet sent to the client (Node's `res.writableLength`). */
  readonly writableLength: number;
}

export type StreamEndReason = 'max_duration' | 'server_shutdown' | 'source_closed';

// An env value of 0 passes limit parsing, and Node runs a 0 ms timer every ~1 ms. These floors prevent that.
const MIN_FLUSH_INTERVAL_MS = 10;
const MIN_HEARTBEAT_MS = 1000;
const MIN_DURATION_MS = 1000;
// Node fires a longer timer after 1 ms (TimeoutOverflowWarning), so an env value past ~24.8 days would expire at once.
const MAX_TIMER_MS = 2_147_483_647;

const timerDelay = (ms: number, floor: number) => Math.min(Math.max(ms, floor), MAX_TIMER_MS);

/**
 * Owns one stream's response body: SSE framing, batching, the per-stream rate limit, value truncation,
 * heartbeats and the max-duration timer. It never queues without bound: past the rate, or while a slow client
 * leaves more than maxWriteBufferBytes unsent, it drops and counts.
 *
 * start() runs the timers as soon as the response is open; the `open` frame waits for sendOpen(), which the
 * service calls once the plugin reports its source ready. Messages pushed before that are held, not sent.
 */
export class SsePump {
  private queue: StreamMessage[] = [];
  private dropped = 0;
  private windowStart = 0;
  private windowCount = 0;
  private timers: Array<ReturnType<typeof setTimeout>> = [];
  private closed = false;
  private opened = false;

  constructor(
    private readonly writer: SseWriter,
    private readonly limits: Pick<
      QueryStreamLimits,
      'flushIntervalMs' | 'heartbeatMs' | 'maxMessagesPerSecond' | 'maxMessageBytes' | 'maxWriteBufferBytes'
    >,
    private readonly now: () => number = Date.now
  ) {}

  get isClosed(): boolean {
    return this.closed;
  }

  /** Heartbeats, batching and the max duration, from the moment the response is open. */
  start(durationMs: number, onExpire: () => void): void {
    if (this.closed) return;
    this.windowStart = this.now();
    this.timers.push(setInterval(() => this.flush(), timerDelay(this.limits.flushIntervalMs, MIN_FLUSH_INTERVAL_MS)));
    this.timers.push(setInterval(() => this.heartbeat(), timerDelay(this.limits.heartbeatMs, MIN_HEARTBEAT_MS)));
    this.timers.push(setTimeout(onExpire, timerDelay(durationMs, MIN_DURATION_MS)));
  }

  /** The `open` frame, once: the source is connected. Idempotent. */
  sendOpen(maxBufferSize: number): void {
    if (this.closed || this.opened) return;
    this.opened = true;
    this.send('open', { maxBufferSize });
  }

  push(messages: StreamMessage[]): void {
    if (this.closed) return;
    for (const message of messages) {
      if (!this.admit()) {
        this.dropped++;
        continue;
      }
      this.queue.push(this.capSize(message));
    }
  }

  reportDropped(count: number): void {
    if (count > 0) this.dropped += count;
  }

  flush(): void {
    if (this.closed || !this.opened || (this.queue.length === 0 && this.dropped === 0)) return;
    // A client that reads slower than the stream produces: drop rather than let the response buffer grow.
    if (this.writer.writableLength > this.limits.maxWriteBufferBytes) {
      this.dropped += this.queue.length;
      this.queue = [];
      return;
    }
    this.send('messages', { messages: this.queue, dropped: this.dropped });
    this.queue = [];
    this.dropped = 0;
  }

  error(code: string, message: string, retryable: boolean, description?: string): void {
    if (this.closed) return;
    this.flush();
    this.send('error', { code, message, ...(description ? { description } : {}), retryable });
    this.close();
  }

  end(reason: StreamEndReason): void {
    if (this.closed) return;
    this.flush();
    this.send('end', { reason });
    this.close();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.timers.forEach((t) => clearTimeout(t));
    this.timers = [];
    this.writer.end();
  }

  private heartbeat(): void {
    if (!this.closed) this.writer.write(': heartbeat\n\n');
  }

  private admit(): boolean {
    const t = this.now();
    if (t - this.windowStart >= 1000) {
      this.windowStart = t;
      this.windowCount = 0;
    }
    if (this.windowCount >= this.limits.maxMessagesPerSecond) return false;
    this.windowCount++;
    return true;
  }

  private capSize(message: StreamMessage): StreamMessage {
    const size = Buffer.byteLength(JSON.stringify(message.value ?? null));
    if (size <= this.limits.maxMessageBytes) return message;
    return { ...message, value: null, truncated: true, size };
  }

  private send(event: string, data: unknown): void {
    if (this.closed) return;
    this.writer.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }
}
