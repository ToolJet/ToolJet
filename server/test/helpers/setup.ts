/** App factory with caching, license mocking, and DB lifecycle for tests. */
import { DynamicModule, INestApplication, ValidationPipe, VersioningType, VERSION_NEUTRAL } from '@nestjs/common';
import { RedisService } from '@modules/redis/service';
import { RedisThrottlerStorage } from '@modules/rate-limit/redis-throttler-storage';
import { getQueueToken } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { WORKFLOW_EXECUTION_QUEUE } from '@modules/workflows/constants';
import { Reflector } from '@nestjs/core';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { DataSource as TypeOrmDataSource, QueryRunner } from 'typeorm';
import { getDataSourceToken } from '@nestjs/typeorm';
import { AppModule } from '@modules/app/module';
import { WorkflowsModule } from '@modules/workflows/module';
import { SsrfModule } from '@modules/ssrf/module';
import { AllExceptionsFilter } from '@modules/app/filters/all-exceptions-filter';
import { ResponseInterceptor } from '@modules/app/interceptors/response.interceptor';
import { Logger } from 'nestjs-pino';
import { WsAdapter } from '@nestjs/platform-ws';
import * as cookieParser from 'cookie-parser';
import { LicenseTermsService } from '@modules/licensing/interfaces/IService';
import LicenseBase from '@modules/licensing/configs/LicenseBase';
import { getLicenseFieldValue } from '@modules/licensing/helper';
import { LICENSE_FIELD } from '@modules/licensing/constants';
import { BASIC_PLAN_TERMS as CE_BASIC_PLAN_TERMS } from '@modules/licensing/constants/PlanTerms';
import { Terms } from '@modules/licensing/interfaces/terms';
import * as fs from 'fs';
import { getEnvVars } from 'scripts/database-config-utils';
import { setConnectionInstance } from '@helpers/database.helper';
import { InternalTable } from '@entities/internal_table.entity';

// ---------------------------------------------------------------------------
// Environment loading (runs once at module load time)
// ---------------------------------------------------------------------------

globalThis.TOOLJET_VERSION = fs.readFileSync('./.version', 'utf8').trim();

const _testEnvVars = getEnvVars();
for (const [key, value] of Object.entries(_testEnvVars)) {
  if (process.env[key] === undefined && typeof value === 'string') {
    process.env[key] = value;
  }
}

// ---------------------------------------------------------------------------
// DataSource singletons
// ---------------------------------------------------------------------------

let _defaultDataSource: TypeOrmDataSource;
let _tooljetDbDataSource: TypeOrmDataSource;

/** Reports a teardown failure without failing the spec. jest-setup.ts silences console.error. */
function logTeardownError(what: string, error: unknown) {
  process.stderr.write(`[test teardown] ${what}: ${error instanceof Error ? error.stack : String(error)}\n`);
}

/**
 * Destroy all known TypeORM DataSources (closes pool connections) without running
 * NestJS lifecycle hooks. Use after closeAllCachedApps(), for pools it left open.
 */
export async function destroyAllDataSources() {
  if (_defaultDataSource?.isInitialized) {
    await _defaultDataSource.destroy().catch((e) => logTeardownError('default DataSource', e));
  }
  if (_tooljetDbDataSource?.isInitialized) {
    await _tooljetDbDataSource.destroy().catch((e) => logTeardownError('tooljetDb DataSource', e));
  }
}

/** Captures TypeORM DataSource singletons from the NestJS app for use by test helpers. */
export function setDataSources(nestApp: INestApplication) {
  _defaultDataSource = nestApp.get(getDataSourceToken('default')) as TypeOrmDataSource;
  try {
    _tooljetDbDataSource = nestApp.get<TypeOrmDataSource>(getDataSourceToken('tooljetDb'));
  } catch {
    // tooljetDb connection may not exist in all test configurations
  }
  // cached-app reuse skips the GetConnection ctor; resync so dbTransactionWrap reads the active app's DataSource
  setConnectionInstance(_defaultDataSource);
}

/** Returns the default TypeORM DataSource. Throws if setDataSources() was not called. */
export function getDefaultDataSource(): TypeOrmDataSource {
  if (!_defaultDataSource) {
    throw new Error('DataSource not initialized. Call setDataSources(app) in beforeAll.');
  }
  return _defaultDataSource;
}

/** Returns the ToolJet DB DataSource, or undefined if not configured. */
export function getTooljetDbDataSource(): TypeOrmDataSource | undefined {
  return _tooljetDbDataSource;
}

// ---------------------------------------------------------------------------
// App context cache — one slot per edition in each spec file, no eviction.
// `plan` reconfigures the mock, not the app.
// ---------------------------------------------------------------------------

interface CachedAppSlot {
  app: INestApplication;
  realClose: () => Promise<void>;
}

const _cache: Record<string, CachedAppSlot> = {};

/**
 * Closes all cached NestJS apps so DB connections are released gracefully.
 *
 * Called by the test environment after all hooks in each spec file complete.
 * A globalTeardown runs in the Jest parent, outside the spec's module runtime.
 */
export async function closeAllCachedApps(): Promise<void> {
  for (const [key, slot] of Object.entries(_cache)) {
    try {
      await slot.realClose();
    } catch (error) {
      // Continue closing the remaining cached apps.
      logTeardownError(`closing the ${key} app`, error);
    }
    delete _cache[key];
  }
}

function isCachedApp(app: INestApplication): boolean {
  return Object.values(_cache).some((slot) => slot.app === app);
}

/**
 * Closes the NestJS test application and releases DataSource references.
 * Cached apps are shared within a spec file. Real close() is stored and called
 * by the test environment after the spec finishes.
 */
export async function closeTestApp(app: INestApplication | undefined): Promise<void> {
  if (!app || isCachedApp(app)) return;
  await app.close();
  // Restore DataSources from the most recently used cached app (prefer EE).
  const fallback = _cache['ee'] || Object.values(_cache)[0];
  if (fallback) {
    setDataSources(fallback.app);
  } else {
    _defaultDataSource = undefined as any;
    _tooljetDbDataSource = undefined as any;
  }
}

// ---------------------------------------------------------------------------
// Two-level transaction isolation (no-op proxy)
//
// Suite transaction: wraps the entire spec (beforeAll seed + all tests).
// Test savepoints:   isolate individual tests within the suite.
//
// The QR proxy is a no-op: service code's start/commit/rollback are silently
// ignored. All queries route through the suite transaction. No savepoints
// from the proxy = no concurrent collision.
//
// Suite TX (real BEGIN/ROLLBACK)
//   └─ beforeAll seed data
//   └─ SAVEPOINT test_1    ← beginTestTransaction
//   │    └─ test body
//   └─ ROLLBACK TO test_1  ← rollbackTestTransaction
//   └─ SAVEPOINT test_2
//   └─ ...
// ROLLBACK                  ← rollbackSuiteTransaction
// ---------------------------------------------------------------------------

// Suite-level: one real transaction per spec file
let _suiteQR: QueryRunner | undefined;
let _suiteQR_tj: QueryRunner | undefined;
let _suiteOrigCreateQR: ((...args: any[]) => QueryRunner) | undefined;
let _suiteOrigCreateQR_tj: ((...args: any[]) => QueryRunner) | undefined;
// Track which DataSource the suite TX was created on (for edition-switch detection)
let _suiteDS: TypeOrmDataSource | undefined;

// Test-level: SAVEPOINT name within the suite transaction
let _testSavepoint: string | undefined;
let _testSavepointId = 0;
// Last savepoint that was actually created — recovery anchor when TX aborts between tests
let _lastGoodSavepoint: string | undefined;

/** No-op proxy: routes all queries through the suite QR, ignores transaction management. */
function createQRProxy(realQR: QueryRunner): QueryRunner {
  return new Proxy(realQR, {
    get(target, prop, receiver) {
      if (prop === 'release') return async () => {};
      if (prop === 'startTransaction') return async () => {};
      if (prop === 'commitTransaction') return async () => {};
      if (prop === 'rollbackTransaction') return async () => {};
      if (prop === 'isTransactionActive') return true;
      return Reflect.get(target, prop, receiver);
    },
  });
}

/** Starts a suite-level transaction. Installs the no-op proxy on both DataSources. */
export async function beginSuiteTransaction() {
  if (!_defaultDataSource) return;
  const ds = getDefaultDataSource();

  // Edition switch: suite TX is on a different DataSource. Rollback the old one
  // so we can start fresh on the new DataSource (the no-op proxy must be
  // installed on the DataSource that tests actually use).
  if (_suiteQR && _suiteDS && _suiteDS !== ds) {
    const origDs = _defaultDataSource;
    _defaultDataSource = _suiteDS;
    await rollbackSuiteTransaction();
    _defaultDataSource = origDs;
  }

  if (_suiteQR) return;
  _suiteDS = ds;
  _suiteOrigCreateQR = ds.createQueryRunner.bind(ds);
  _suiteQR = _suiteOrigCreateQR();
  await _suiteQR.connect();
  await _suiteQR.startTransaction();
  ds.createQueryRunner = () => createQRProxy(_suiteQR!);

  const tjDs = getTooljetDbDataSource();
  if (tjDs) {
    _suiteOrigCreateQR_tj = tjDs.createQueryRunner.bind(tjDs);
    _suiteQR_tj = _suiteOrigCreateQR_tj();
    await _suiteQR_tj.connect();
    await _suiteQR_tj.startTransaction();
    tjDs.createQueryRunner = () => createQRProxy(_suiteQR_tj!);
  }
}

/** Rolls back the suite-level transaction. Call in afterAll. */
export async function rollbackSuiteTransaction() {
  if (!_suiteQR) return;
  const ds = getDefaultDataSource();
  await _suiteQR.rollbackTransaction();
  await _suiteQR.release();
  _suiteQR = undefined;
  if (_suiteOrigCreateQR) {
    ds.createQueryRunner = _suiteOrigCreateQR as any;
    _suiteOrigCreateQR = undefined;
  }

  // Clean up tooljetDb QR regardless of whether the DataSource ref still exists.
  // closeTestApp() on a non-cached app can clear _tooljetDbDataSource while
  // the suite TX is still active — unconditional cleanup prevents a QR leak.
  if (_suiteQR_tj) {
    try {
      await _suiteQR_tj.rollbackTransaction();
      await _suiteQR_tj.release();
    } catch {
      /* best effort */
    }
    _suiteQR_tj = undefined;
  }
  const tjDs = getTooljetDbDataSource();
  if (tjDs && _suiteOrigCreateQR_tj) {
    tjDs.createQueryRunner = _suiteOrigCreateQR_tj as any;
  }
  _suiteOrigCreateQR_tj = undefined;
  _suiteDS = undefined;
  _testSavepointId = 0;
  _lastGoodSavepoint = undefined;
}

/** Creates a SAVEPOINT within the suite transaction. Call in beforeEach. */
export async function beginTestTransaction() {
  if (!_defaultDataSource) return;
  // Lazy start: spec's beforeAll (initTestApp) set up the DataSource,
  // but our beforeAll ran first (no DataSource yet). Start now.
  if (!_suiteQR) await beginSuiteTransaction();
  if (!_suiteQR) return;
  _testSavepoint = `test_${++_testSavepointId}`;
  try {
    await createTestSavepoint(_testSavepoint);
  } catch (err) {
    // TX aborted between tests (stray async server work): rewind to anchor, retry
    if (!_lastGoodSavepoint) throw err;
    await _suiteQR.query(`ROLLBACK TO SAVEPOINT ${_lastGoodSavepoint}`);
    if (_suiteQR_tj) {
      await _suiteQR_tj.query(`ROLLBACK TO SAVEPOINT ${_lastGoodSavepoint}`);
    }
    await createTestSavepoint(_testSavepoint);
  }
  _lastGoodSavepoint = _testSavepoint;
}

async function createTestSavepoint(name: string) {
  await _suiteQR.query(`SAVEPOINT ${name}`);
  if (_suiteQR_tj) {
    await _suiteQR_tj.query(`SAVEPOINT ${name}`);
  }
}

/** Recovers an aborted suite TX (stray async server work between tests). Returns false when not applicable. */
export async function recoverAbortedSuiteTx(): Promise<boolean> {
  if (!_suiteQR || !_testSavepoint) return false;
  await _suiteQR.query(`ROLLBACK TO SAVEPOINT ${_testSavepoint}`);
  if (_suiteQR_tj) {
    await _suiteQR_tj.query(`ROLLBACK TO SAVEPOINT ${_testSavepoint}`);
  }
  return true;
}

/** Rolls back to the test SAVEPOINT. Call in afterEach. */
export async function rollbackTestTransaction() {
  if (!_suiteQR || !_testSavepoint) return;
  await _suiteQR.query(`ROLLBACK TO SAVEPOINT ${_testSavepoint}`);
  if (_suiteQR_tj) {
    await _suiteQR_tj.query(`ROLLBACK TO SAVEPOINT ${_testSavepoint}`);
  }
  _testSavepoint = undefined;
}

/**
 * Opt out of the no-op proxy for tests that verify real transaction semantics.
 * Rolls back the suite transaction, runs the callback with real DB transactions,
 * then re-enters the suite transaction. Safe even if the callback throws.
 *
 * Currently used by: tooljet-db-import-export.service.spec.ts (bulk import rollback test).
 */
export async function withRealTransactions(fn: () => Promise<void>, { resetAfter = false } = {}) {
  // rollbackSuiteTransaction drops the current test's SAVEPOINT. beginTestTransaction
  // opens a fresh one on the new suite transaction so afterEach can still roll back to it.
  const inTest = !!_testSavepoint;
  await rollbackSuiteTransaction();
  try {
    await fn();
  } finally {
    // fn's rows are committed, and later spec files in the same shard would read them (extra users,
    // workspaces). resetAfter wipes them; leave it off only when the spec cleans up itself.
    if (resetAfter) await resetDB();
    await beginSuiteTransaction();
    if (inTest) await beginTestTransaction();
  }
}

/** withRealTransactions, then wipes what fn committed so later spec files in the shard never read it. */
export const withRealTransactionsThenReset = (fn: () => Promise<void>) =>
  withRealTransactions(fn, { resetAfter: true });

// ---------------------------------------------------------------------------
// App factory
// ---------------------------------------------------------------------------

/** Plan → Terms mapping. Unknown plans throw; the EE helper registers the rest. */
const PLAN_TO_TERMS: Record<string, Partial<Terms>> = {
  basic: CE_BASIC_PLAN_TERMS as Partial<Terms>,
};

/** Adds or overrides plan terms. Module-scoped, so it lasts for the current spec file. */
export function registerPlanTerms(terms: Record<string, Partial<Terms>>): void {
  Object.assign(PLAN_TO_TERMS, terms);
}

/** Creates a real LicenseBase instance for the given plan. */
function createLicenseInstance(plan: string): LicenseBase {
  const terms = PLAN_TO_TERMS[plan];
  if (!terms)
    throw new Error(
      `No test terms for plan '${plan}'. Register them with registerPlanTerms() or move the spec to ee/test.`
    );
  const futureDate = new Date();
  futureDate.setMinutes(futureDate.getMinutes() + 30);
  return new (LicenseBase as any)(CE_BASIC_PLAN_TERMS, terms, new Date(), new Date(), futureDate, plan);
}

/**
 * Creates a LicenseTermsService mock that survives jest.resetAllMocks().
 * Uses real LicenseBase + getLicenseFieldValue — same resolution as production.
 */
function createResilientLicenseTermsMock(plan: string) {
  const mock = {
    _licenseInstance: createLicenseInstance(plan),

    getLicenseTerms(field: string | string[]) {
      const resolve = (f: string) => getLicenseFieldValue(f as LICENSE_FIELD, mock._licenseInstance);
      if (Array.isArray(field)) {
        const result: Record<string, any> = {};
        for (const key of field) result[key] = resolve(key);
        return Promise.resolve(result);
      }
      return Promise.resolve(resolve(field));
    },

    getLicenseTermsInstance(field?: string | string[]) {
      if (field) {
        const resolve = (f: string) => getLicenseFieldValue(f as LICENSE_FIELD, mock._licenseInstance);
        if (Array.isArray(field)) {
          const result: Record<string, any> = {};
          for (const key of field) result[key] = resolve(key);
          return Promise.resolve(result);
        }
        return Promise.resolve(resolve(field));
      }
      return Promise.resolve(getLicenseFieldValue(LICENSE_FIELD.ALL, mock._licenseInstance));
    },
  };
  return mock;
}

export type TestLicenseTermsMock = ReturnType<typeof createResilientLicenseTermsMock>;

/** Reconfigures the mock's LicenseBase instance for the given plan. */
export function configurePlanMock(app: INestApplication, plan: string) {
  const lts = app.get(LicenseTermsService) as TestLicenseTermsMock;
  if (!lts._licenseInstance) return; // not our mock — skip
  lts._licenseInstance = createLicenseInstance(plan);
}

async function configureApp(app: INestApplication, moduleRef: { get: <T>(token: unknown) => T }): Promise<void> {
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  // Mirrors main.ts's interceptor setup — without it, RequestContext.setLocals(...) never
  // becomes an emitted 'auditLogEntry' event, so audit-log e2e assertions can't pass.
  app.useGlobalInterceptors(
    new ResponseInterceptor(moduleRef.get(Reflector), moduleRef.get(Logger), moduleRef.get(EventEmitter2))
  );
  app.useGlobalFilters(new AllExceptionsFilter(moduleRef.get(Logger)));
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.useWebSocketAdapter(new WsAdapter(app));
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: VERSION_NEUTRAL,
  });
}

export interface InitTestAppOptions {
  /** Local browser harness origin; applied before Nest installs its routes. */
  browserOrigin?: string;
  /** Edition to simulate. Default: 'ce'. Each edition loads different modules — gets its own cache slot. */
  edition?: 'ce' | 'ee' | 'cloud';
  /**
   * License plan to simulate. Default: 'basic'.
   * Does NOT create a new app — reconfigures the LicenseTermsService mock
   * on the cached app to return plan-appropriate values.
   */
  plan?: 'basic' | 'starter' | 'pro' | 'team' | 'enterprise' | 'trial';
  /**
   * When true, bypasses the context cache and creates a fresh NestJS app.
   * Use when tests need env vars set before app creation (e.g., ThrottlerModule config).
   * The fresh app is NOT cached and will be properly closed by closeTestApp().
   */
  freshApp?: boolean;
  /** Modules registered alongside AppModule. Called only when a new app is built, after TOOLJET_EDITION is set. */
  extraModules?: () => Promise<DynamicModule[]>;
  /**
   * @deprecated No-op. WorkflowsModule is now always mounted in the test app; kept so
   * existing workflow specs that pass it keep compiling.
   */
  withWorkflows?: boolean;
}

export interface InitTestAppResult {
  app: INestApplication;
}

// Each test reuses the same loopback IP and seeded accounts. Isolate their
// counters just like the rows inside the test savepoint, including the local fallback.
class TestThrottlerStorage extends RedisThrottlerStorage {
  override increment(key: string, ...args: [number, number, number, string]) {
    return super.increment(key.startsWith('auth:') ? `${key}:${_testSavepointId}` : key, ...args);
  }
}

/** Creates or reuses a cached NestJS test app for the given edition, configured with the specified license plan. */
export async function initTestApp(options?: InitTestAppOptions): Promise<InitTestAppResult> {
  const { edition = 'ce', plan = 'basic', freshApp = false, extraModules } = options ?? {};

  // Cache key: only edition matters. Plan reconfigures the mock, not the app.
  const isCacheable = !freshApp;
  const cacheKey = isCacheable ? edition : undefined;

  if (cacheKey && _cache[cacheKey]) {
    const slot = _cache[cacheKey];
    try {
      const ds = slot.app.get(getDataSourceToken('default')) as TypeOrmDataSource;
      if (ds.isInitialized) {
        // Restore spies left by previous describes on shared services.
        // Without this, jest.resetAllMocks() in afterEach leaves spies installed
        // but returning undefined — poisoning the next describe's service calls.
        jest.restoreAllMocks();
        setDataSources(slot.app);
        await beginSuiteTransaction();
        configurePlanMock(slot.app, plan);
        await clearRateLimitCounters(slot.app);
        return { app: slot.app };
      }
    } catch {
      // DataSource retrieval failed — app was destroyed externally
    }
    delete _cache[cacheKey];
  }

  // Set edition env var so AppModule and getImportPath() resolve correctly.
  process.env.TOOLJET_EDITION = edition;

  const moduleBuilder = Test.createTestingModule({
    imports: [
      await AppModule.register({ IS_GET_CONTEXT: true }),
      // AppModule skips WorkflowsModule when IS_GET_CONTEXT is set, so mount its controllers here.
      await WorkflowsModule.register({ IS_GET_CONTEXT: true }, true),
      // Same for SsrfModule: mounts the settings API; the runtime config publisher stays out (unit-tested).
      await SsrfModule.register({ IS_GET_CONTEXT: true }, true),
      ...((await extraModules?.()) ?? []),
    ],
  });

  moduleBuilder.overrideProvider(RedisThrottlerStorage).useClass(TestThrottlerStorage);
  moduleBuilder.overrideProvider(LicenseTermsService).useValue(createResilientLicenseTermsMock(plan));

  const moduleRef = await moduleBuilder.compile();
  const app = moduleRef.createNestApplication(
    options?.browserOrigin ? { cors: { origin: options.browserOrigin, credentials: true } } : {}
  );

  await configureApp(app, moduleRef);
  await app.init();
  if (edition !== 'ce') await waitForWorkflowWorker(app);
  setDataSources(app);
  await beginSuiteTransaction();
  configurePlanMock(app, plan);

  // Cache the app for reuse within this spec file with the same edition.
  // Store real close() for spec teardown; override to no-op so
  // spec files that call app.close() directly can't destroy the shared app.
  if (cacheKey) {
    const realClose = app.close.bind(app);
    app.close = async () => {};
    _cache[cacheKey] = { app, realClose };
  }

  await clearRateLimitCounters(app);
  return { app };
}

// In-process worker's Redis connects lazily; wait so a suite's first sync run doesn't 503.
async function waitForWorkflowWorker(app: INestApplication, timeoutMs = 20_000): Promise<void> {
  let queue: Queue;
  try {
    queue = app.get<Queue>(getQueueToken(WORKFLOW_EXECUTION_QUEUE), { strict: false });
  } catch {
    return;
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if ((await queue.getWorkers()).length) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  console.warn(`No workflow worker registered within ${timeoutMs} ms; sync runs in this suite will get 503`);
}

// Redis counters outlive the app: clear per suite.
async function clearRateLimitCounters(app: INestApplication): Promise<void> {
  try {
    const redis = app.get(RedisService, { strict: false }).getClient();
    for (const pattern of ['tj:rl:*', 'tj:wfq:*', 'tj:wfdepth:*', 'tj:wfslots:*']) {
      let cursor = '0';
      do {
        const [next, keys] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 500);
        if (keys.length) await redis.del(...keys);
        cursor = next;
      } while (cursor !== '0');
    }
  } catch {
    // No Redis in this suite: nothing was counted there either
  }
}

// ---------------------------------------------------------------------------
// Database cleanup / reset
// ---------------------------------------------------------------------------

async function dropTooljetDbTables() {
  const ds = getDefaultDataSource();
  const tooljetDbDs = getTooljetDbDataSource();

  const internalTables = (await ds.manager.find(InternalTable, { select: ['id'] })) as InternalTable[];

  if (tooljetDbDs) {
    for (const table of internalTables) {
      await tooljetDbDs.query(`DROP TABLE IF EXISTS "${table.id}" CASCADE`);
    }
  }
}

/** Resets the test database. No-op when transaction rollback is active. */
export async function resetDB() {
  if (process.env.NODE_ENV !== 'test') return;
  // Transaction rollback active — no TRUNCATE needed.
  if (_suiteQR) return;
  await dropTooljetDbTables();

  const ds = getDefaultDataSource();
  if (!ds.isInitialized) await ds.initialize();

  // Tables with entity metadata registered but no longer in the schema
  const skippedTables = [
    'app_group_permissions',
    'data_source_group_permissions',
    'group_permissions',
    'user_group_permissions',
  ];

  const entities = ds.entityMetadatas;

  const existingRows: { table_name: string }[] = await ds.query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`
  );
  const existingSet = new Set(existingRows.map((r) => r.table_name));

  const tables: string[] = [];
  for (const entity of entities) {
    if (skippedTables.includes(entity.tableName)) continue;
    if (entity.tableName === 'instance_settings') continue;
    if (!existingSet.has(entity.tableName)) continue;
    tables.push(`"${entity.tableName}"`);
  }

  if (tables.length > 0) {
    // With context caching, the pg pool is shared across tests in the spec.
    // Do NOT call pg_terminate_backend — it kills connections from our own pool,
    // corrupting the shared pool and causing "Connection terminated" errors.
    // The zombie fixes (no ScheduleModule, no ioredis reconnection) eliminate
    // the lingering backends that pg_terminate_backend was trying to clean up.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await ds.query(`TRUNCATE ${tables.join(', ')} RESTART IDENTITY CASCADE`);
        break;
      } catch (err: unknown) {
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
          continue;
        }
        const message = err instanceof Error ? err.message.substring(0, 120) : String(err);
        console.error('resetDB: TRUNCATE failed after 3 attempts:', message);
      }
    }
  }

  if (existingSet.has('instance_settings'))
    await ds.query(`UPDATE "instance_settings" SET value='true' WHERE key='ALLOW_PERSONAL_WORKSPACE'`);
}
