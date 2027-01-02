import { ConfigService } from '@nestjs/config';

function parsePositiveInt(raw: unknown, fallback: number): number {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export const queryLibraryThrottlerConfig = (config: ConfigService) => [
  {
    ttl: parsePositiveInt(config.get('DATA_QUERY_RUN_TTL'), 1000),
    limit: parsePositiveInt(config.get('DATA_QUERY_RUN_LIMIT'), 50),
  },
];
