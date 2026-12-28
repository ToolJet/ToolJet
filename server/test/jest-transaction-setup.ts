/**
 * Two-level transaction isolation for test specs.
 *
 * Suite transaction (beforeAll/afterAll): wraps the entire spec — beforeAll
 * seed data + all tests. ROLLBACK in afterAll undoes everything.
 *
 * Test savepoints (beforeEach/afterEach): isolate individual tests within the
 * suite. beforeEach seed data builds on top of beforeAll data, then rolls back.
 *
 * The suite transaction starts lazily in the first beforeEach (after the spec's
 * beforeAll has called initTestApp and set up the DataSource).
 */
import {
  rollbackSuiteTransaction,
  beginTestTransaction,
  rollbackTestTransaction,
  closeAllCachedApps,
  destroyAllDataSources,
} from './helpers/setup';

// Capture esbuild ref at load time — require() fails after Jest tears down the module env.
let esbuildRef: { stop: () => void } | undefined;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  esbuildRef = require('esbuild');
} catch {
  // ignore — esbuild optional at load time
}

// NOTE: No beforeAll hook for beginSuiteTransaction(). It starts lazily inside
// beginTestTransaction() on the first call. This is because setupFilesAfterEnv
// beforeAll runs BEFORE the spec's beforeAll (where initTestApp sets up the
// DataSource). The lazy start waits until the DataSource is available.
beforeEach(async () => {
  try {
    await beginTestTransaction();
  } catch (e) {
    console.error('[TXN] beginTestTransaction FAILED:', (e as Error).message);
  }
});

afterEach(async () => {
  try {
    await rollbackTestTransaction();
  } catch (e) {
    console.error('[TXN] rollbackTestTransaction FAILED:', (e as Error).message);
  }
});

afterAll(async () => {
  try {
    await rollbackSuiteTransaction();
  } catch (e) {
    console.error('[TXN] rollbackSuiteTransaction FAILED:', (e as Error).message);
  }
  try {
    esbuildRef?.stop();
  } catch {
    // ignore — cleanup best-effort
  }
});

// Jest creates a new runtime for every spec file. Wait for the final spec hook,
// then close the cached apps before running another file. Apps go first: their shutdown hooks
// and active jobs still need the pools. destroyAllDataSources() covers an app that failed to close.
(globalThis as typeof globalThis & { tooljetTestCleanup?: () => Promise<void> }).tooljetTestCleanup = async () => {
  await closeAllCachedApps();
  await destroyAllDataSources();
};
