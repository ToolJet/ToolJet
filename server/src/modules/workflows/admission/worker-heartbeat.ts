// Heartbeat zset instead of CLIENT LIST, which some managed Redis services disable.
export const WORKER_HEARTBEAT_EVERY_MS = 10_000;
export const WORKER_HEARTBEAT_TTL_MS = 30_000;

export const workerHeartbeatKey = (queuePrefix: string | undefined) => `tj:wf:workers:{${queuePrefix ?? 'bull'}}`;
