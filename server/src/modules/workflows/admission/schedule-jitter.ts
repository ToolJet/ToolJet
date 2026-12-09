import { createHash } from 'crypto';

// Stable per-schedule offset: spreads same-cron bursts, keeps each schedule evenly spaced.
export function scheduleJitterMs(scheduleId: string, maxSeconds: number): number {
  if (!scheduleId || !(maxSeconds > 0)) return 0;
  const bucket = createHash('sha256').update(scheduleId).digest().readUInt32BE(0);
  return bucket % (Math.floor(maxSeconds * 1000) + 1);
}
