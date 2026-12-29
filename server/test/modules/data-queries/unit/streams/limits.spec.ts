/** @group platform */
import { readQueryStreamLimits } from '@modules/data-queries/streams/limits';

describe('readQueryStreamLimits', () => {
  it('uses the documented defaults when nothing is set', () => {
    expect(readQueryStreamLimits(() => undefined)).toEqual({
      enabled: true,
      maxPerPod: 200,
      maxPerWorkspace: 50,
      maxPerUser: 5,
      maxDurationMs: 3_600_000,
      previewMaxDurationMs: 60_000,
      heartbeatMs: 25_000,
      flushIntervalMs: 250,
      maxMessagesPerSecond: 200,
      maxMessageBytes: 65_536,
      maxBufferSize: 1000,
      maxInitialMessages: 100,
      maxWriteBufferBytes: 1_048_576,
    });
  });

  it('reads every variable, and ignores garbage or negatives', () => {
    const env: Record<string, string> = {
      QUERY_STREAM_ENABLED: 'false',
      QUERY_STREAM_MAX_PER_POD: '10',
      QUERY_STREAM_MAX_PER_WORKSPACE: '0',
      QUERY_STREAM_MAX_PER_USER: 'abc',
      QUERY_STREAM_MAX_DURATION_MS: '-5',
      QUERY_STREAM_MAX_INITIAL_MESSAGES: '7',
      QUERY_STREAM_MAX_WRITE_BUFFER_BYTES: '2048',
    };
    const limits = readQueryStreamLimits((k) => env[k]);
    expect(limits.enabled).toBe(false);
    expect(limits.maxPerPod).toBe(10);
    expect(limits.maxPerWorkspace).toBe(0); // 0 is a real value: no streams for any workspace
    expect(limits.maxPerUser).toBe(5);
    expect(limits.maxDurationMs).toBe(3_600_000);
    expect(limits.maxInitialMessages).toBe(7);
    expect(limits.maxWriteBufferBytes).toBe(2048);
  });
});
