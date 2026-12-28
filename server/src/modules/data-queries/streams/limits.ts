export function parsePositiveInt(raw: unknown, fallback: number): number {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function parseBool(raw: unknown, fallback: boolean): boolean {
  if (raw === undefined || raw === null || raw === '') return fallback;
  return String(raw).trim().toLowerCase() === 'true';
}

/** Every limit of streaming queries. Counters built on these are per pod: there is no shared store. */
export interface QueryStreamLimits {
  enabled: boolean;
  maxPerPod: number;
  maxPerWorkspace: number;
  maxPerUser: number;
  maxDurationMs: number;
  previewMaxDurationMs: number;
  heartbeatMs: number;
  flushIntervalMs: number;
  maxMessagesPerSecond: number;
  maxMessageBytes: number;
  maxBufferSize: number;
  maxInitialMessages: number;
  /** Bytes the response may hold unsent (a slow client) before batches are dropped and counted. */
  maxWriteBufferBytes: number;
}

export function readQueryStreamLimits(get: (key: string) => unknown): QueryStreamLimits {
  const int = (key: string, fallback: number) => parsePositiveInt(get(key), fallback);
  return {
    enabled: parseBool(get('QUERY_STREAM_ENABLED'), true),
    maxPerPod: int('QUERY_STREAM_MAX_PER_POD', 200),
    maxPerWorkspace: int('QUERY_STREAM_MAX_PER_WORKSPACE', 50),
    maxPerUser: int('QUERY_STREAM_MAX_PER_USER', 5),
    maxDurationMs: int('QUERY_STREAM_MAX_DURATION_MS', 3_600_000),
    previewMaxDurationMs: int('QUERY_STREAM_PREVIEW_MAX_DURATION_MS', 60_000),
    heartbeatMs: int('QUERY_STREAM_HEARTBEAT_MS', 25_000),
    flushIntervalMs: int('QUERY_STREAM_FLUSH_INTERVAL_MS', 250),
    maxMessagesPerSecond: int('QUERY_STREAM_MAX_MESSAGES_PER_SECOND', 200),
    maxMessageBytes: int('QUERY_STREAM_MAX_MESSAGE_BYTES', 65_536),
    maxBufferSize: int('QUERY_STREAM_MAX_BUFFER_SIZE', 1000),
    maxInitialMessages: int('QUERY_STREAM_MAX_INITIAL_MESSAGES', 100),
    maxWriteBufferBytes: int('QUERY_STREAM_MAX_WRITE_BUFFER_BYTES', 1_048_576),
  };
}
