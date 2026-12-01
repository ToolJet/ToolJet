export type McpTransportKind = 'streamable-http' | 'sse';

export class StreamLostError extends Error {
  constructor() {
    super('The connection to the MCP server dropped before the tool answered');
    this.name = 'StreamLostError';
  }
}

// What the MCP SDK reports through onerror when the stream carrying a request's response is gone for good.
// Other onerror events (the optional GET listen stream failing to open, a timer-driven reconnect attempt,
// one unparsable message) leave the call able to finish.
const FATAL_STREAMABLE_PREFIXES = ['SSE stream disconnected', 'Maximum reconnection attempts', 'Failed to reconnect:'];

export function isFatalStreamError(error: unknown, transport: McpTransportKind): boolean {
  if (!(error instanceof Error)) return false;
  if (transport === 'sse') return true; // every response arrives on the one SSE stream
  return FATAL_STREAMABLE_PREFIXES.some((prefix) => error.message.startsWith(prefix));
}
