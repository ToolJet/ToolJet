import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import { RedisRateLimiter } from './redis-rate-limiter';

const FALLBACK_WARNING_INTERVAL_MS = 60_000;

// The record type isn't exported from the package root
type ThrottlerStorageRecord = Awaited<ReturnType<ThrottlerStorage['increment']>>;
/** blockedAtLimit: the limit that set a block; absent on the per-pod fallback. */
export type RateLimitRecord = ThrottlerStorageRecord & { blockedAtLimit?: number };

// Redis down: count per pod (library in-memory storage), warn at most once a minute.
@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage, OnApplicationShutdown {
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private readonly localFallback = new ThrottlerStorageService();
  private lastFallbackWarningAt = 0;

  constructor(private readonly rateLimiter: RedisRateLimiter) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string
  ): Promise<RateLimitRecord> {
    try {
      const hit = await this.rateLimiter.hit(`${key}:${throttlerName}`, {
        windowMs: ttl,
        limit,
        blockMs: blockDuration,
      });
      // The library reports both times in whole seconds, rounded up
      return {
        totalHits: hit.totalHits,
        timeToExpire: Math.ceil(hit.timeToExpireMs / 1000),
        isBlocked: hit.isBlocked,
        timeToBlockExpire: Math.ceil(hit.timeToBlockExpireMs / 1000),
        blockedAtLimit: hit.blockedAtLimit,
      };
    } catch (error) {
      this.warnFallback(error as Error);
      return this.localFallback.increment(key, ttl, limit, blockDuration, throttlerName);
    }
  }

  onApplicationShutdown(): void {
    this.localFallback.onApplicationShutdown();
  }

  private warnFallback(error: Error): void {
    const now = Date.now();
    if (now - this.lastFallbackWarningAt < FALLBACK_WARNING_INTERVAL_MS) return;
    this.lastFallbackWarningAt = now;
    this.logger.warn(`Rate limits are counting per pod: Redis is unavailable (${error?.message})`);
  }
}
