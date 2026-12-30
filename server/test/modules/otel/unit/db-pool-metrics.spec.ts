import { createServer } from 'net';
import type { AddressInfo, Server } from 'net';
import { metrics } from '@opentelemetry/api';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import { Pool } from 'pg';
import type { PoolClient, PoolConfig } from 'pg';
import { ormconfig } from 'ormconfig';
import { dbPoolMetricViews, initializeDbPoolMetrics, trackDbPool } from '@otel/db-pool-metrics';
import { ATTR, METRIC } from '@otel/semconv';

/** @group platform */
describe('database pool metrics', () => {
  const { host, port, username, password, database } = ormconfig as Record<string, any>;
  const connection: PoolConfig = { host, port, user: username, password, database, max: 1 };
  let exporter: InMemoryMetricExporter;
  let provider: MeterProvider;
  let pools: Pool[];

  beforeEach(() => {
    exporter = new InMemoryMetricExporter(AggregationTemporality.DELTA);
    provider = new MeterProvider({
      readers: [new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 600_000 })],
      views: dbPoolMetricViews,
    });
    metrics.setGlobalMeterProvider(provider);
    initializeDbPoolMetrics();
    pools = [];
  });

  afterEach(async () => {
    await Promise.all(pools.map((pool) => pool.end()));
    await provider.shutdown();
    metrics.disable();
  });

  const track = (name: string, options: PoolConfig = {}) => {
    const pool = new Pool({ ...connection, ...options });
    pools.push(pool);
    trackDbPool(name, pool);
    return pool;
  };

  // Every exported point as [meter, attributes, value].
  const exported = async (metric: string) => {
    await provider.forceFlush();
    return exporter
      .getMetrics()
      .flatMap(({ scopeMetrics }) => scopeMetrics)
      .flatMap(({ scope, metrics: found }) =>
        found
          .filter(({ descriptor }) => descriptor.name === metric)
          .flatMap(({ dataPoints }) => dataPoints.map((point) => [scope.name, point.attributes, point.value] as const))
      );
  };
  const waits = async (name: string) =>
    (await exported(METRIC.DB_CONNECTION_WAIT_TIME))
      .filter(([, attributes]) => attributes[ATTR.DB_POOL_NAME] === name)
      .map(([, attributes, value]) => ({
        errorType: attributes[ATTR.ERROR_TYPE],
        ...(value as { count: number; max: number }),
      }));

  it('should record how long a request waited for a busy connection', async () => {
    const pool = track('main');
    const first = await pool.connect();
    const second = pool.connect();
    setTimeout(() => first.release(), 200);
    (await second).release();

    const [wait] = await waits('main');
    expect(wait).toMatchObject({ errorType: undefined, count: 2 });
    expect(wait.max).toBeGreaterThanOrEqual(0.19);
  });

  it('should tell a full pool apart from an unreachable database', async () => {
    const full = track('main', { connectionTimeoutMillis: 100 });
    const client = await full.connect();
    await expect(full.connect()).rejects.toThrow('timeout exceeded when trying to connect');
    client.release();

    const silent: Server = createServer().listen(0, '127.0.0.1');
    await new Promise((resolve) => silent.once('listening', resolve));
    const unreachable = track('tooljet_db', {
      host: '127.0.0.1',
      port: (silent.address() as AddressInfo).port,
      connectionTimeoutMillis: 100,
    });
    await expect(unreachable.connect()).rejects.toThrow('connection timeout');
    silent.close();

    expect((await waits('main')).map(({ errorType }) => errorType)).toEqual([undefined, 'pool_timeout']);
    expect((await waits('tooljet_db')).map(({ errorType }) => errorType)).toEqual(['connect_timeout']);
  });

  it('should count each pool separately', async () => {
    const main = track('main');
    const tooljetDb = track('tooljet_db', { max: 2 });
    const client = await main.connect();
    const waiting = main.connect();
    (await tooljetDb.connect()).release();

    const values = async (metric: string) =>
      (await exported(metric)).map(([, attributes, value]) => [...Object.values(attributes), value]);
    expect(await values(METRIC.DB_CONNECTION_COUNT)).toEqual([
      ['main', 'used', 1],
      ['main', 'idle', 0],
      ['tooljet_db', 'used', 0],
      ['tooljet_db', 'idle', 1],
    ]);
    exporter.reset();
    expect(await values(METRIC.DB_CONNECTION_PENDING)).toEqual([
      ['main', 1],
      ['tooljet_db', 0],
    ]);
    exporter.reset();
    expect(await values(METRIC.DB_CONNECTION_MAX)).toEqual([
      ['main', 1],
      ['tooljet_db', 2],
    ]);

    client.release();
    (await waiting).release();
  });

  it('should pass the client, the error and release through to a callback', async () => {
    const pool = track('main', { connectionTimeoutMillis: 100 });
    const connect = () =>
      new Promise<{ error?: Error; client?: PoolClient; release: () => void }>((resolve) =>
        pool.connect((error, client, release) => resolve({ error, client, release }))
      );

    const held = await connect();
    expect(held.error).toBeUndefined();
    expect((await held.client.query('SELECT 1 AS one')).rows).toEqual([{ one: 1 }]);
    const refused = await connect();
    expect(refused.error.message).toBe('timeout exceeded when trying to connect');
    expect(refused.client).toBeUndefined();

    held.release();
    expect(pool.idleCount).toBe(1);
    expect((await pool.query('SELECT 2 AS two')).rows).toEqual([{ two: 2 }]);
  });

  it('should count a request once when its pool is registered twice', async () => {
    const pool = track('main');
    trackDbPool('main', pool);
    await pool.query('SELECT 1');

    expect((await waits('main')).map(({ count }) => count)).toEqual([1]);
  });

  it("should replace the pg instrumentation's counts, which mix pools together", async () => {
    const library = metrics.getMeter('@opentelemetry/instrumentation-pg');
    library.createUpDownCounter(METRIC.DB_CONNECTION_COUNT).add(3441);
    library.createUpDownCounter(METRIC.DB_CONNECTION_PENDING).add(-1);
    library.createHistogram('db.client.operation.duration').record(1);
    await track('main').query('SELECT 1');

    const meters = async (metric: string) => [...new Set((await exported(metric)).map(([meter]) => meter))];
    expect(await meters(METRIC.DB_CONNECTION_COUNT)).toEqual(['tooljet-app']);
    expect(await meters(METRIC.DB_CONNECTION_PENDING)).toEqual(['tooljet-app']);
    expect(await meters('db.client.operation.duration')).toEqual(['@opentelemetry/instrumentation-pg']);
  });
});
