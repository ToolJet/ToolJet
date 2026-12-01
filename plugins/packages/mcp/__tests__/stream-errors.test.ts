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

  it('should end the call on any legacy SSE error after connect', () => {
    expect(isFatalStreamError(new Error('SSE error: terminated'), 'sse')).toBe(true);
  });
});
