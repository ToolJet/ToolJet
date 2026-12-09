import { Injectable, OnModuleInit } from '@nestjs/common';
import { CustomDomainRepository, LIVE_DOMAIN } from './repository';
import { RedisService } from '@modules/redis/service';
import { TransactionLogger } from '@modules/logging/service';

@Injectable()
export class CustomDomainCacheService implements OnModuleInit {
  private readonly CACHE_PREFIX = 'custom_domain:org:';
  private readonly TTL_SECONDS = 300; // 5 minutes

  constructor(
    private readonly repository: CustomDomainRepository,
    private readonly redisService: RedisService,
    private readonly logger: TransactionLogger
  ) {}

  onModuleInit() {
    // Seed the CORS origins set so it's available before the first request
    this.rebuildOriginsSet().catch((err) => {
      this.logger.error(`Failed to seed CORS origins on startup: ${err.message}`);
    });

    // Seed the pending-domains flag so the scheduler knows whether to poll
    this.seedPendingFlag().catch((err) => {
      this.logger.error(`Failed to seed pending flag on startup: ${err.message}`);
    });
  }

  /**
   * Returns the active custom domain for an organization, or null if none.
   * Cache stores empty string for orgs with no active domain (negative cache).
   * This avoids repeated DB lookups for orgs that haven't configured a domain.
   */
  async getActiveDomainForOrg(organizationId: string): Promise<string | null> {
    try {
      const redis = this.redisService.getClient();
      const key = `${this.CACHE_PREFIX}${organizationId}`;
      const cached = await redis.get(key);
      if (cached !== null) return cached || null;

      const record = await this.repository.findActiveByOrganizationId(organizationId);
      const domain = record?.domain ?? '';
      await redis.set(key, domain, 'EX', this.TTL_SECONDS).catch(() => {});
      return domain || null;
    } catch (error) {
      this.logger.error(`Failed to get active domain for org ${organizationId}: ${error.message}`);
      // Fallback: try DB directly if Redis failed
      try {
        const record = await this.repository.findActiveByOrganizationId(organizationId);
        return record?.domain ?? null;
      } catch {
        return null; // Falls back to TOOLJET_HOST in getHostForOrganization
      }
    }
  }

  async invalidate(organizationId: string): Promise<void> {
    try {
      await this.redisService.getClient().del(`${this.CACHE_PREFIX}${organizationId}`);
    } catch (error) {
      this.logger.error(`Failed to invalidate cache for org ${organizationId}: ${error.message}`);
    }
  }

  // --- CORS origins map (cross-pod shared cache) ---

  // A hash of origin -> owning workspace id.
  private readonly ORIGINS_KEY = 'custom_domain:cors_origin_orgs';
  private readonly ORIGINS_TTL_SECONDS = 700; // ~12 min — outlasts the 10-min scheduler interval

  /**
   * Rebuilds the Redis hash of all live custom domain origins and their workspaces.
   * Called whenever a domain is activated, deactivated, or deleted.
   * Uses a pipeline for atomicity: DEL + HSET + EXPIRE.
   */
  async rebuildOriginsSet(): Promise<void> {
    try {
      const redis = this.redisService.getClient();
      const activeDomains = await this.repository.find({ where: LIVE_DOMAIN, select: ['domain', 'organizationId'] });
      const origins: Record<string, string> = {};
      for (const d of activeDomains) origins[`https://${d.domain.toLowerCase()}`] = d.organizationId;
      const pipeline = redis.pipeline();
      pipeline.del(this.ORIGINS_KEY);
      if (activeDomains.length > 0) {
        pipeline.hset(this.ORIGINS_KEY, origins);
        pipeline.expire(this.ORIGINS_KEY, this.ORIGINS_TTL_SECONDS);
      }
      const results = await pipeline.exec();
      let anyError = false;
      if (results) {
        for (const [err] of results) {
          if (err) {
            this.logger.error(`Pipeline command failed during CORS origins rebuild: ${err.message}`);
            anyError = true;
          }
        }
      }
      if (!anyError) {
        this.logger.log(`Rebuilt CORS origins map in Redis: ${activeDomains.length} origin(s)`);
      }
    } catch (error) {
      this.logger.error(`Failed to rebuild CORS origins map: ${error.message}`);
    }
  }

  /**
   * Returns live custom domain origins mapped to their workspace id, from Redis.
   * Returns null if Redis is empty/down (caller should fall back to DB).
   */
  async getOriginsMap(): Promise<Map<string, string> | null> {
    try {
      const entries = await this.redisService.getClient().hgetall(this.ORIGINS_KEY);
      if (!entries || Object.keys(entries).length === 0) return null;
      return new Map(Object.entries(entries));
    } catch (error) {
      this.logger.error(`Failed to read CORS origins from Redis: ${error.message}`);
      return null;
    }
  }

  // --- Pending-domains flag (gates the scheduler) ---

  private readonly PENDING_FLAG_KEY = 'custom_domain:has_pending';

  async setPendingFlag(): Promise<void> {
    try {
      await this.redisService.getClient().set(this.PENDING_FLAG_KEY, '1');
    } catch (error) {
      this.logger.error(`Failed to set pending flag: ${error.message}`);
    }
  }

  async clearPendingFlag(): Promise<void> {
    try {
      await this.redisService.getClient().del(this.PENDING_FLAG_KEY);
    } catch (error) {
      this.logger.error(`Failed to clear pending flag: ${error.message}`);
    }
  }

  async hasPendingDomains(): Promise<boolean> {
    try {
      const value = await this.redisService.getClient().get(this.PENDING_FLAG_KEY);
      return value === '1';
    } catch (error) {
      this.logger.error(`Failed to check pending flag: ${error.message}`);
      return true; // Fail open — let scheduler run if Redis is down
    }
  }

  private async seedPendingFlag(): Promise<void> {
    const redis = this.redisService.getClient();
    const pending = await this.repository.findPendingDomains(1);
    if (pending.length > 0) {
      await redis.set(this.PENDING_FLAG_KEY, '1');
      this.logger.log('Pending-domains flag seeded: pending domains found');
    } else {
      await redis.del(this.PENDING_FLAG_KEY);
      this.logger.log('Pending-domains flag seeded: no pending domains');
    }
  }
}
