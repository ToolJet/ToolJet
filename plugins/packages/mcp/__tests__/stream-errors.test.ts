/**
 * @jest-environment ./packages/mcp/__tests__/helpers/node-web-environment.js
 */
import { SseError } from '../lib/sdk';
import { isFatalStreamError } from '../lib/stream-errors';

describe('isFatalStreamError', () => {
  it('should end the call when a Streamable HTTP response stream is gone', () => {
    expect(isFatalStreamError(new Error('SSE stream disconnected: TypeError: terminated'), 'streamable-http')).toBe(
      true
    );
    expect(isFatalStreamError(new Error('Maximum reconnection attempts (2) exceeded.'), 'streamable-http')).toBe(true);
    expect(isFatalStreamError(new Error('Failed to reconnect: boom'), 'streamable-http')).toBe(true);
  });

  it('should ignore harmless Streamable HTTP events', () => {
    expect(isFatalStreamError(new Error('Failed to open SSE stream: Not Found'), 'streamable-http')).toBe(false);
    expect(isFatalStreamError(new Error('Failed to reconnect SSE stream: boom'), 'streamable-http')).toBe(false);
    expect(isFatalStreamError(new Error('Unexpected token in JSON'), 'streamable-http')).toBe(false);
    expect(isFatalStreamError('not an error', 'streamable-http')).toBe(false);
  });

  it('should let the SDK resume a disconnect once the stream has sent an event id', () => {
    const disconnected = new Error('SSE stream disconnected: TypeError: terminated');
    expect(isFatalStreamError(disconnected, 'streamable-http', true)).toBe(false);
    expect(isFatalStreamError(new Error('Maximum reconnection attempts (2) exceeded.'), 'streamable-http', true)).toBe(
      true
    );
    expect(isFatalStreamError(new Error('Failed to reconnect: boom'), 'streamable-http', true)).toBe(true);
    expect(isFatalStreamError(new SseError(undefined, 'terminated', {} as never), 'sse', true)).toBe(true);
  });

  it('should end the call when the legacy SSE connection fails', () => {
    expect(isFatalStreamError(new SseError(undefined, 'terminated', {} as never), 'sse')).toBe(true);
  });

  it('should ignore a legacy SSE error that leaves the stream usable', () => {
    expect(isFatalStreamError(new Error('Unexpected token'), 'sse')).toBe(false);
  });
});
