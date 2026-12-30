import { metrics } from '@opentelemetry/api';
import type { Histogram, ObservableResult } from '@opentelemetry/api';
import { AggregationType } from '@opentelemetry/sdk-metrics';
import type { ViewOptions } from '@opentelemetry/sdk-metrics';
import type { Pool, PoolClient } from 'pg';
import { ATTR, BUCKETS_SECONDS, METRIC } from './semconv';

type ConnectCallback = (error: Error | undefined, client: PoolClient | undefined, release: (err?: any) => void) => void;

// The pg instrumentation keeps one running count for all pools, so its numbers are wrong with more than one.
export const dbPoolMetricViews: ViewOptions[] = [METRIC.DB_CONNECTION_COUNT, METRIC.DB_CONNECTION_PENDING].map(
  (instrumentName) => ({
    meterName: '@opentelemetry/instrumentation-pg',
    instrumentName,
    aggregation: { type: AggregationType.DROP },
  })
);

const pools = new Map<string, Pool>();
let waitTime: Histogram | undefined;

export const initializeDbPoolMetrics = () => {
  const meter = metrics.getMeter('tooljet-app');

  waitTime = meter.createHistogram(METRIC.DB_CONNECTION_WAIT_TIME, {
    description: 'Time a request waited for a database connection, including opening a new one',
    unit: 's',
    advice: { explicitBucketBoundaries: [...BUCKETS_SECONDS.DB_CONNECTION_WAIT] },
  });

  const observePools = (name: string, description: string, observe: (pool: Pool, report: Report) => void) =>
    meter.createObservableGauge(name, { description, unit: '{connection}' }).addCallback((result: ObservableResult) => {
      for (const [poolName, pool] of pools) {
        observe(pool, (value, attributes) => result.observe(value, { [ATTR.DB_POOL_NAME]: poolName, ...attributes }));
      }
    });

  observePools(METRIC.DB_CONNECTION_COUNT, 'Open connections, by state', (pool, report) => {
    report(pool.totalCount - pool.idleCount, { [ATTR.DB_CONNECTION_STATE]: 'used' });
    report(pool.idleCount, { [ATTR.DB_CONNECTION_STATE]: 'idle' });
  });
  observePools(METRIC.DB_CONNECTION_PENDING, 'Requests waiting for a connection', (pool, report) =>
    report(pool.waitingCount)
  );
  observePools(METRIC.DB_CONNECTION_MAX, 'Most connections the pool may open', (pool, report) =>
    report(pool.options.max)
  );
};

type Report = (value: number, attributes?: Record<string, string>) => void;

/** Reports a pool under `name` and times every wait for one of its connections. */
export const trackDbPool = (name: string, pool: Pool) => {
  if (pools.get(name) === pool) return;
  pools.set(name, pool);

  const connect = pool.connect as (callback?: ConnectCallback) => Promise<PoolClient> | void;
  const timedConnect = (callback?: ConnectCallback) => {
    const startedAt = performance.now();
    if (callback) {
      return connect.call(pool, (error, client, release) => {
        recordWait(name, startedAt, error);
        callback(error, client, release);
      });
    }
    // Return the pool's own promise. A derived one could surface a failed connect as an unhandled rejection.
    const connection = connect.call(pool) as Promise<PoolClient>;
    connection.then(
      () => recordWait(name, startedAt),
      (error) => recordWait(name, startedAt, error)
    );
    return connection;
  };
  pool.connect = timedConnect as Pool['connect'];
};

const recordWait = (poolName: string, startedAt: number, error?: Error) => {
  try {
    waitTime?.record((performance.now() - startedAt) / 1000, {
      [ATTR.DB_POOL_NAME]: poolName,
      ...(error && { [ATTR.ERROR_TYPE]: errorType(error) }),
    });
  } catch {
    // Observability must never break database access
  }
};

// pg-pool gives its two timeouts no code, only a message.
const errorType = (error: Error & { code?: string }): string => {
  if (error.message === 'timeout exceeded when trying to connect') return 'pool_timeout';
  if (error.message === 'Connection terminated due to connection timeout') return 'connect_timeout';
  return error.code || 'other';
};
