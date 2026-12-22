import {
  appBundledLibraryQueries,
  libraryBundleApps,
  matchLibraryQuery,
} from '@modules/data-queries/library/library-export.util';
import { assertLibraryConsumerOptions } from '@modules/data-queries/library/add-to-library.util';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { DataQuery } from '@entities/data_query.entity';
import { LibraryQuery } from '@entities/library_query.entity';
import { LibraryQueryDraft } from '@entities/library_query_draft.entity';
import { LibraryQueryVersion } from '@entities/library_query_version.entity';
import {
  isLibraryUuid,
  parseLibraryReference,
  resolveLibraryReference,
  LIBRARY_KIND,
} from '@modules/data-queries/library/library-query.util';

// One plan spans recursive imports sharing a transaction manager. Newly inserted
// parents can join it; a concurrently discovered existing parent requires a retry.
const importLocks = new WeakMap<EntityManager, Set<string>>();

// A query row as callers hold it: its own `kind`, or its data source's.
type QueryLike = { kind?: string; dataSource?: { kind: string }; options?: object | null };
// `previous` is the stored row before this write; omit it for a row that did not exist.
export type LibraryPinWrite = QueryLike & { previous?: QueryLike };

const isLibrary = (query: QueryLike): boolean => (query.kind ?? query.dataSource?.kind) === LIBRARY_KIND;
const optionsOf = (query: QueryLike): Record<string, unknown> => (query.options ?? {}) as Record<string, unknown>;

// Null when the row is not a library consumer.
const referenceOf = (query: QueryLike | undefined): { queryId: unknown; versionId: unknown } | null =>
  query && isLibrary(query)
    ? { queryId: optionsOf(query).libraryQueryId, versionId: optionsOf(query).libraryQueryVersionId }
    : null;

// A write sets or changes a reference when the row becomes a library consumer or its pinned query/version moves.
// A malformed reference counts too: there is nothing to carry along, so a user write must supply a real one.
const changesReference = (write: LibraryPinWrite): boolean => {
  const next = referenceOf(write);
  if (!next) return false;
  if (!isLibraryUuid(next.queryId) || !isLibraryUuid(next.versionId)) return true;
  const before = referenceOf(write.previous);
  return !before || before.queryId !== next.queryId || before.versionId !== next.versionId;
};

// Stable id order, so concurrent bulk writes cannot deadlock.
async function lockParents(
  manager: EntityManager,
  organizationId: string,
  mustExist: Set<string>,
  carried: string[]
): Promise<void> {
  for (const id of [...new Set([...mustExist, ...carried])].sort()) {
    if (mustExist.has(id)) await lockLibraryQuery(manager, id, organizationId);
    else await lockLibraryQueryIfExists(manager, id, organizationId);
  }
}

// Locks a library query of this workspace if it exists; null when it does not.
export async function lockLibraryQueryIfExists(
  manager: EntityManager,
  queryId: string,
  organizationId: string
): Promise<LibraryQuery | null> {
  const planned = importLocks.get(manager);
  if (planned && !planned.has(queryId))
    throw new ConflictException('Library queries changed during import. Retry the import.');
  await manager.query('SELECT id FROM library_queries WHERE id = $1 AND organization_id = $2 FOR UPDATE', [
    queryId,
    organizationId,
  ]);
  return manager.findOne(LibraryQuery, { where: { id: queryId, organizationId } });
}

// Hold this lock until the caller's transaction commits, including consumer persistence.
export async function lockLibraryQuery(
  manager: EntityManager,
  queryId: string,
  organizationId: string
): Promise<LibraryQuery> {
  const query = await lockLibraryQueryIfExists(manager, queryId, organizationId);
  if (!query) throw new NotFoundException('Library query not found');
  return query;
}

// True when some write sets or changes a library reference: only those need the licence.
export const setsLibraryReference = (writes: LibraryPinWrite[]): boolean => writes.some(changesReference);

// True when a query write involves the library: a row (stored or target) of kind `library`, or a write setting a
// reference. Other writes skip the consumer row locks below and run exactly as before the library existed.
export const writeTouchesLibrary = (kinds: (string | undefined)[], writes: LibraryPinWrite[]): boolean =>
  kinds.includes(LIBRARY_KIND) || setsLibraryReference(writes);

// Locks a consumer row before rereading its source and options, so a concurrent library delete or reference change
// can't slip between read and write. Refuses a save that would drop a stored reference (another tab converted the
// query). Null when the row is not there.
export async function readLibraryConsumerForWrite(
  manager: EntityManager,
  where: { id: string; appVersionId?: string },
  options?: unknown
): Promise<DataQuery | null> {
  if (where.appVersionId)
    await manager.query('SELECT id FROM data_queries WHERE id = $1 AND app_version_id = $2 FOR UPDATE', [
      where.id,
      where.appVersionId,
    ]);
  else await manager.query('SELECT id FROM data_queries WHERE id = $1 FOR UPDATE', [where.id]);
  const stored = await manager.findOne(DataQuery, {
    where,
    select: {
      id: true,
      appVersionId: true,
      name: true,
      dataSourceId: true,
      options: true,
      dataSource: { kind: true },
    },
    relations: { dataSource: true },
  });
  if (stored && options !== undefined) assertLibraryConsumerOptions(stored.dataSource?.kind, stored.options, options);
  return stored;
}

// Bulk form, after the caller's scoped reads: locks the rows in id order (concurrent bulk writes cannot deadlock),
// rereads them with the same scope and refuses each posted options set that would drop a stored reference.
export async function relockLibraryConsumers(
  manager: EntityManager,
  organizationId: string,
  versionId: string,
  writes: { id: string; options?: unknown }[]
): Promise<DataQuery[]> {
  await manager.query('SELECT id FROM data_queries WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [
    [...new Set(writes.map(({ id }) => id))].sort(),
  ]);
  const stored: DataQuery[] = [];
  for (const { id, options } of writes) {
    const query = await manager.findOne(DataQuery, {
      where: { id, appVersionId: versionId, dataSource: { organizationId } },
      relations: ['dataSource'],
    });
    if (!query) throw new ForbiddenException('You do not have permission to access this resource');
    assertLibraryConsumerOptions(query.dataSource?.kind, query.options, options);
    stored.push(query);
  }
  return stored;
}

// Locks the parent of every library consumer a user write touches. Only a reference being set or changed is checked
// (parent and snapshot must exist). An unchanged reference may point at a library query that is not in this
// workspace (imported, pulled from git, or deleted): it is locked only if it exists, and running it reports the
// missing query. Returns the snapshot each set or changed reference points at.
export async function lockLibraryPins(
  manager: EntityManager,
  organizationId: string,
  writes: LibraryPinWrite[]
): Promise<Array<LibraryQueryDraft | LibraryQueryVersion>> {
  const checked = writes.filter(changesReference).map((write) => {
    const options = optionsOf(write);
    if (!isLibraryUuid(options.libraryQueryId)) throw new BadRequestException('A library query ID is required');
    return { queryId: options.libraryQueryId, versionId: parseLibraryReference(options).id };
  });
  const carried = writes
    .filter((write) => !changesReference(write))
    .map((write) => referenceOf(write)?.queryId)
    .filter(isLibraryUuid);
  await lockParents(manager, organizationId, new Set(checked.map((pin) => pin.queryId)), carried);
  const snapshots: Array<LibraryQueryDraft | LibraryQueryVersion> = [];
  for (const pin of checked)
    snapshots.push((await resolveLibraryReference(pin.queryId, pin.versionId, manager)).snapshot);
  return snapshots;
}

// For writes that copy references without changing them (version create, import, git pull): nothing is checked,
// whatever the reference holds is kept.
export async function lockCarriedLibraryPins(
  manager: EntityManager,
  organizationId: string,
  queries: QueryLike[]
): Promise<void> {
  const carried = queries.map((query) => referenceOf(query)?.queryId).filter(isLibraryUuid);
  await lockParents(manager, organizationId, new Set(), carried);
}

// True while `withLibraryImportLocks` holds its plan for this manager (only bundles with library content get one).
export const libraryImportLocksHeld = (manager: EntityManager): boolean => importLocks.has(manager);

export function registerImportedLibraryQuery(manager: EntityManager, queryId: string): void {
  importLocks.get(manager)?.add(queryId);
}

// The parts of an exported app (or module) bundle the lock plan reads.
type ImportBundle = {
  appV2?: ImportBundle;
  libraryQueries?: unknown;
  dataQueries?: (QueryLike & { dataSourceId?: string })[];
  dataSources?: { id: string; kind: string }[];
  modules?: ImportBundle[];
};

// Every library query id a library-kind query in this app pins, bundled or not.
function pinnedLibraryQueryIds(app: ImportBundle): string[] {
  return (app.dataQueries ?? [])
    .filter((query) => {
      const source = (app.dataSources ?? []).find((source) => source.id === query.dataSourceId);
      return (source?.kind ?? query.kind) === LIBRARY_KIND;
    })
    .map((query) => optionsOf(query).libraryQueryId)
    .filter(isLibraryUuid);
}

// Git never imports bundled library queries, so only pins count there. A malformed `libraryQueries` counts as content:
// the lock plan refuses it (`appBundledLibraryQueries`, which the import preflight runs too).
const bundlesLibraryQueries = (app: ImportBundle, isGitApp: boolean): boolean =>
  !isGitApp &&
  app.libraryQueries !== undefined &&
  (!Array.isArray(app.libraryQueries) || app.libraryQueries.length > 0);

// In memory, no SQL: true when some app in the recursive bundle pins a library query or (outside git) bundles library
// queries. Exactly the bundles `withLibraryImportLocks` plans locks for; most apps carry neither.
export const bundleHasLibraryContent = (bundle: unknown, isGitApp = false): boolean =>
  libraryBundleApps<ImportBundle>(bundle).some(
    (app) => bundlesLibraryQueries(app, isGitApp) || pinnedLibraryQueryIds(app).length > 0
  );

// Call once before recursively importing modules, not after each child's writes.
// The current bundle's identity/reference fields are independent of snapshot format.
// Parents that are not in this workspace are planned but not locked: their references are carried as-is.
export async function withLibraryImportLocks<T>(
  manager: EntityManager,
  organizationId: string,
  bundle: unknown,
  isGitApp: boolean,
  operation: () => Promise<T>
): Promise<T> {
  if (libraryImportLocksHeld(manager) || !bundleHasLibraryContent(bundle, isGitApp)) return operation();
  const apps = libraryBundleApps<ImportBundle>(bundle);

  const parents = new Set<string>();
  const bundles = apps.map((app) => appBundledLibraryQueries(app, isGitApp));
  const existing = bundles.some((bundled) => bundled.length)
    ? await manager.find(LibraryQuery, { where: { organizationId } })
    : [];
  apps.forEach((app, index) => {
    const claimed = new Set<string>();
    for (const incoming of bundles[index]) {
      const target = matchLibraryQuery(existing, incoming, claimed);
      if (target) {
        claimed.add(target.id);
        parents.add(target.id);
      }
    }
    // Every referenced id, bundled or not: an unlicensed import keeps the exporter's ids (locking a foreign id is a no-op).
    for (const id of pinnedLibraryQueryIds(app)) parents.add(id);
  });

  for (const id of [...parents].sort()) await lockLibraryQueryIfExists(manager, id, organizationId);
  importLocks.set(manager, parents);
  try {
    return await operation();
  } finally {
    importLocks.delete(manager);
  }
}
