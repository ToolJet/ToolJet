import { SseError } from './sdk';

export type McpTransportKind = 'streamable-http' | 'sse';

export class StreamLostError extends Error {
  constructor() {
    super('The connection to the MCP server dropped before the tool answered');
    this.name = 'StreamLostError';
  }
}

// SDK onerror messages meaning the call's response stream is gone; reconnect-timer and parse errors are not.
// A disconnect on a stream that has sent an event id is resumed by the SDK; only a failed resume is final then.
const DISCONNECTED_PREFIX = 'SSE stream disconnected';
const FATAL_STREAMABLE_PREFIXES = [DISCONNECTED_PREFIX, 'Maximum reconnection attempts', 'Failed to reconnect:'];

export function isFatalStreamError(error: unknown, transport: McpTransportKind, resumable = false): boolean {
  if (!(error instanceof Error)) return false;
  // Every response arrives on the one SSE stream, and only SseError is that connection failing; an unparsable
  // message or a failed POST is reported as a plain Error and leaves the stream usable.
  if (transport === 'sse') return error instanceof SseError;
  if (resumable && error.message.startsWith(DISCONNECTED_PREFIX)) return false;
  return FATAL_STREAMABLE_PREFIXES.some((prefix) => error.message.startsWith(prefix));
}
