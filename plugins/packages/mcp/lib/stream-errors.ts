import { SseError } from './sdk';

export type McpTransportKind = 'streamable-http' | 'sse';

export class StreamLostError extends Error {
  constructor() {
    super('The connection to the MCP server dropped before the tool answered');
    this.name = 'StreamLostError';
  }
}

// What the MCP SDK reports through onerror when the stream carrying a request's response is gone for good.
// Other onerror events (a timer-driven reconnect attempt, one unparsable message, a failed client POST) leave
// the call able to finish. The Streamable HTTP session never opens the optional GET listen stream (see session.ts;
// only a Last-Event-ID resumption GET reaches the server), so these messages concern the call's own response stream.
const FATAL_STREAMABLE_PREFIXES = ['SSE stream disconnected', 'Maximum reconnection attempts', 'Failed to reconnect:'];

export function isFatalStreamError(error: unknown, transport: McpTransportKind): boolean {
  if (!(error instanceof Error)) return false;
  // Every response arrives on the one SSE stream, and only SseError is that connection failing; an unparsable
  // message or a failed POST is reported as a plain Error and leaves the stream usable.
  if (transport === 'sse') return error instanceof SseError;
  return FATAL_STREAMABLE_PREFIXES.some((prefix) => error.message.startsWith(prefix));
}
