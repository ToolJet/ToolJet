import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';
import { randomUUID } from 'crypto';
import { RedisService } from '@modules/redis/service';

export interface RedisClientProvider {
  getClient(): Redis;
}

export interface RateLimitWindow {
  /** Each hit counts for this long (sliding window). */
  windowMs: number;
  limit: number;
  /** Once over the limit, refuse for this long. Defaults to the window. */
  blockMs?: number;
}

export interface RateLimitHit {
  totalHits: number;
  timeToExpireMs: number;
  isBlocked: boolean;
  timeToBlockExpireMs: number;
  /** While blocked: the limit that set the block. */
  blockedAtLimit?: number;
}

// KEYS hits,block; ARGV windowMs,limit,blockMs,member → {hits,ttlMs,blocked,blockTtlMs,blockedAtLimit}; Redis TIME so skewed pods agree.
// Block value 'limit:<n>': a raised limit lifts the block; unreadable values hold it.
const HIT_SCRIPT = `
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local window = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local block = tonumber(ARGV[3])

redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)

local blockTtl = redis.call('PTTL', KEYS[2])
if blockTtl > 0 then
  local stored = string.match(redis.call('GET', KEYS[2]) or '', '^limit:(%d+)$')
  local blockedAt = stored and tonumber(stored)
  if blockedAt and limit > blockedAt then
    redis.call('DEL', KEYS[2])
  else
    return {limit + 1, window, 1, blockTtl, blockedAt or limit}
  end
end

redis.call('ZADD', KEYS[1], now, ARGV[4])
redis.call('PEXPIRE', KEYS[1], window)
local hits = redis.call('ZCARD', KEYS[1])
local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
local expire = window
if oldest[2] then expire = tonumber(oldest[2]) + window - now end

if hits > limit then
  redis.call('SET', KEYS[2], 'limit:' .. limit, 'PX', block)
  redis.call('DEL', KEYS[1])
  return {hits, expire, 1, block, limit}
end
return {hits, expire, 0, 0}
`;

// {..} hash tag: both keys in one Cluster slot
export const rateLimitKeys = (key: string) => {
  const tag = `tj:rl:{${key}}`;
  return { hits: `${tag}:hits`, block: `${tag}:block` };
};

@Injectable()
export class RedisRateLimiter {
  constructor(@Inject(RedisService) private readonly redis: RedisClientProvider) {}

  /** Records one hit on `key`. Rejects if Redis can't be reached; callers decide the fallback. */
  async hit(key: string, { windowMs, limit, blockMs }: RateLimitWindow): Promise<RateLimitHit> {
    const keys = rateLimitKeys(key);
    const block = Math.max(1, blockMs ?? windowMs);
    const [totalHits, timeToExpireMs, isBlocked, timeToBlockExpireMs, blockedAtLimit] = (await this.redis
      .getClient()
      .eval(HIT_SCRIPT, 2, keys.hits, keys.block, windowMs, limit, block, randomUUID())) as number[];

    return {
      totalHits,
      timeToExpireMs: Math.max(0, timeToExpireMs),
      isBlocked: isBlocked === 1,
      timeToBlockExpireMs: Math.max(0, timeToBlockExpireMs),
      ...(isBlocked === 1 && { blockedAtLimit }),
    };
  }
}
