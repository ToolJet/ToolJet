import { ConfigService } from '@nestjs/config';
import { ThrottlerModuleOptions } from '@nestjs/throttler';
import { RedisThrottlerStorage } from './redis-throttler-storage';

export const webhookThrottlerOptions = (
  config: ConfigService,
  storage: RedisThrottlerStorage
): ThrottlerModuleOptions => ({
  throttlers: [
    {
      ttl: config.get('WEBHOOK_THROTTLE_TTL') || 60000,
      limit: config.get('WEBHOOK_THROTTLE_LIMIT') || 100,
    },
  ],
  storage,
});
