import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { InjectEntityManager } from '@nestjs/typeorm';
import { EntityManager, In, IsNull, QueryRunner } from 'typeorm';
import { isEmpty } from 'lodash';
import { InternalTable } from '@entities/internal_table.entity';
import { InternalTableRelation } from '@entities/internal_table_relation.entity';
import { InternalTableMigration } from '@entities/internal_table_migration.entity';
import { InternalTableMigrationApplication } from '@entities/internal_table_migration_application.entity';
import { RequestContext } from '@modules/request-context/service';
import { findTenantSchema } from 'src/helpers/tooljet_db.helper';
import { buildTableSchemaSnapshot, TableSchemaSnapshot } from '../helpers/table-schema-snapshot';
import {
  findForeignKeyParents,
  parentCoRelationId,
  preferDefaultBranchParents,
} from '../helpers/foreign-key-parent-lookup';
import { foreignKeyHistory, keyHistoryLine, RemovedKey } from '../helpers/foreign-key-history';
import { compareMigrationOrder } from '../helpers/migration-sync';
import { TooljetDbRelationResolverService } from './relation-resolver.service';
import { TooljetDbActions } from '../types';

/**
 * What record() persists: which of the nine structured ops this is, and the exact request it was
 * given. The action is what lets adjudicatePending (and, later, reverse generation) pick the right
 * question to ask of a payload it otherwise cannot interpret.
 */
export interface StructuredMigrationPayload<TRequest = any> {
  action: TooljetDbActions;
  request: TRequest;
  /** The foreign keys the line takes away. */
  removes?: RemovedKey[];
}

/**
 * A migration always gets a name - `migration_name` on the request is a user override (all nine
 * actions expose it, drop_table/drop_column/delete_foreign_key included, now that their routes
 * accept a body), otherwise this generates one from the request shape each action already carries.
 */
function defaultMigrationName(payload: StructuredMigrationPayload): string {
  const { action, request } = payload;
  switch (action) {
    case 'create_table':
      return `Create table "${request.table_name}"`;
    case 'drop_table':
      return `Drop table "${request.table_name}"`;
    case 'edit_table':
      return request.new_table_name
        ? `Rename table to "${request.new_table_name}"`
        : `Edit table "${request.table_name}"`;
    case 'add_column':
      return `Add column "${request.column?.column_name}"`;
    case 'drop_column':
      return `Drop column "${request.column?.column_name}"`;
    case 'edit_column':
      return request.column?.new_column_name
        ? `Rename column "${request.column?.column_name}" to "${request.column?.new_column_name}"`
        : `Edit column "${request.column?.column_name}"`;
    case 'create_foreign_key':
      return `Add foreign key on "${request.table_name}"`;
    case 'update_foreign_key':
      return `Update foreign key on "${request.table_name}"`;
    case 'delete_foreign_key':
      return `Remove foreign key on "${request.table_name}"`;
    default:
      return action;
  }
}

function columnNamed(snapshot: TableSchemaSnapshot, name: string) {
  return snapshot.columns.find((column) => column.name === name);
}

function sameColumnSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((name) => set.has(name));
}

function foreignKeyMatches(
  snapshot: TableSchemaSnapshot,
  request: { column_names: string[]; referenced_column_names: string[] }
) {
  return snapshot.foreign_keys.some(
    (fk) =>
      sameColumnSet(fk.column_names, request.column_names) &&
      sameColumnSet(fk.referenced_column_names, request.referenced_column_names)
  );
}

/**
 * One predicate per structured op, keyed the same way TooljetDbTableOperationsService.getActionHandler
 * is, bar the two that only take keys away: keyRemovalHasRun answers for those. Each asks the recorded request's own question of a live introspection snapshot: "does the
 * table now look like this request was applied?" Sound only while the migration being adjudicated
 * is the most recent thing that happened to this relation - the same contiguity assumption every
 * other snapshot use in this module relies on.
 *
 * Foreign key predicates compare column-name sets only, never the referenced table's identity: the
 * referenced_table a snapshot reports is a physical relation id, and resolving a logical table name
 * to one requires a workspace-scoped lookup a pure predicate does not have. A false-positive confirm
 * here (right columns, wrong referenced table) is not reachable in practice - fetchAndCheckIfValid
 * ForeignKeyTables validates the payload before create_foreign_key/update_foreign_key ever run.
 */
export const ADJUDICATION_PREDICATES: Partial<
  Record<TooljetDbActions, (request: any, snapshot: TableSchemaSnapshot) => boolean>
> = {
  create_table: (request, snapshot) =>
    request.columns.every((column: any) => !!columnNamed(snapshot, column.column_name)),

  // An empty column list only ever happens when the relation itself is gone - Postgres has no way
  // to have a real table with zero columns.
  drop_table: (_request, snapshot) => snapshot.columns.length === 0,

  add_column: (request, snapshot) => !!columnNamed(snapshot, request.column.column_name),

  drop_column: (request, snapshot) => !columnNamed(snapshot, request.column.column_name),

  edit_table: (request, snapshot) =>
    (request.columns as Array<{ old_column?: any; new_column?: any }>).every(({ old_column, new_column }) => {
      const deletedOrRenamed =
        !isEmpty(old_column) && (isEmpty(new_column) || old_column.column_name !== new_column.column_name);
      if (deletedOrRenamed && columnNamed(snapshot, old_column.column_name)) return false;
      if (!isEmpty(new_column) && !columnNamed(snapshot, new_column.column_name)) return false;
      return true;
    }),

  edit_column: (request, snapshot) => {
    const { column } = request;
    const renamed = column.new_column_name && column.new_column_name !== column.column_name;
    if (renamed && columnNamed(snapshot, column.column_name)) return false;
    return !!columnNamed(snapshot, column.new_column_name || column.column_name);
  },

  create_foreign_key: (request, snapshot) =>
    (request.foreign_keys as any[]).every((fk) => foreignKeyMatches(snapshot, fk)),
};

/** A baseline is recorded as the table and, in a second row, all its keys. Replay may leave out a key whose parent is gone. */
const baselineHasRun = ({ foreign_keys: keys }: TableSchemaSnapshot, snapshot: TableSchemaSnapshot) =>
  keys.length ? keys.some((key) => foreignKeyMatches(snapshot, key)) : snapshot.columns.length > 0;

/**
 * Owns the two-table bookkeeping around a structured migration: the migration row itself and its
 * pending application. Real in CE - the chain is not a licensed feature, only promotion is.
 *
 * `record` inserts both rows before the caller runs any DDL, with `resulting_schema` left NULL and
 * `applied_at` left NULL; `confirm` fills both in once the DDL has actually run; `discard` removes
 * both if it didn't. This is the same NULL-means-pending contract the applications table already
 * documents - a crash between record() and confirm()/discard() leaves a row adjudicatePending()
 * resolves the next time this relation is touched.
 */
@Injectable()
export class TooljetDbMigrationRecorderService {
  constructor(
    protected readonly manager: EntityManager,
    @InjectEntityManager('tooljetDb')
    protected readonly tooljetDbManager: EntityManager,
    protected readonly relationResolverService: TooljetDbRelationResolverService
  ) {}

  /**
   * Inserts the migration and its pending application. Runs in its own committed transaction unless
   * `manager` is passed - create_table already opens its own app-DB transaction and must fold this
   * write into it, so its commit and the relation/table-registry writes stay atomic together.
   * Every other structured op records after its own DDL has already committed, so it takes no
   * manager and commits this write immediately.
   *
   * Deliberately does not adjudicate on its own: `record` is called more than once against the
   * same relation within a single request-in-progress (several migrations authored together), and
   * a migration recorded moments ago by this same request is indistinguishable from a genuinely
   * crashed one to adjudicatePending's predicate - its DDL simply hasn't run yet. Callers adjudicate
   * once, immediately before their own first record() for a relation, not on every call.
   */
  async record(
    payload: StructuredMigrationPayload,
    internalTable: InternalTable,
    relation: InternalTableRelation,
    manager?: EntityManager
  ): Promise<InternalTableMigration> {
    const write = (entityManager: EntityManager) =>
      this.insertPendingMigration(payload, internalTable, relation, entityManager);

    if (manager) return write(manager);
    return this.manager.transaction((transactionManager) => write(transactionManager));
  }

  private async insertPendingMigration(
    payload: StructuredMigrationPayload,
    internalTable: InternalTable,
    relation: InternalTableRelation,
    entityManager: EntityManager
  ): Promise<InternalTableMigration> {
    const { sequence, parentMigrationId } = await this.chainTail(internalTable.id, relation.id, entityManager);
    const userGivenName = (payload.request as { migration_name?: string })?.migration_name?.trim();

    const migration = entityManager.create(InternalTableMigration, {
      internalTableId: internalTable.id,
      sequence: String(sequence),
      parentMigrationId,
      branchId: relation.branchId,
      kind: 'structured',
      payload,
      name: (userGivenName || defaultMigrationName(payload)).slice(0, 120),
      resultingSchema: null,
      tooljetVersion: globalThis.TOOLJET_VERSION || null,
      createdBy: (RequestContext.currentContext?.req as any)?.user?.id ?? null,
    });
    await entityManager.save(migration);

    await entityManager.save(
      entityManager.create(InternalTableMigrationApplication, {
        migrationId: migration.id,
        relationId: relation.id,
        appliedAt: null,
      })
    );
    await this.markUnsynced(relation, entityManager);

    return migration;
  }

  /** Authoring a migration makes the relation's chain differ from what was last pushed to git. */
  async markUnsynced(relation: InternalTableRelation, entityManager: EntityManager): Promise<void> {
    // Raw SQL: the column is `update: false`, so neither save() nor update() would write it.
    await entityManager.query(`UPDATE internal_table_relations SET is_synced = false WHERE id = $1`, [relation.id]);
  }

  /**
   * Raw SQL's own recording shape - not insertPendingMigration's. There is no adjudication
   * predicate for arbitrary SQL (a backfill or reference-data insert may not touch the schema at
   * all), so a pending window here is not "not yet adjudicated," it is a state adjudicatePending
   * could wrongly discard even though the SQL already succeeded. Insert the migration and its
   * already-applied application row in one transaction, after the SQL has already run and
   * resultingSchema has already been computed - this method's own transaction is the atomicity
   * boundary, no confirm()/discard() call needed afterward.
   *
   * `payload.name` mirrors the structured path's `migration_name` override - "a migration always
   * gets a name" (see defaultMigrationName above) applies here too, just with no request shape to
   * derive a description from, so the fallback is a fixed string rather than a per-action one.
   */
  async recordRawSql(
    payload: { sql: string; refs: Record<string, string>; name?: string; description?: string },
    internalTable: InternalTable,
    relation: InternalTableRelation,
    resultingSchema: TableSchemaSnapshot,
    revertsMigrationId: string | null,
    manager?: EntityManager
  ): Promise<InternalTableMigration> {
    const write = async (entityManager: EntityManager) => {
      const { sequence, parentMigrationId } = await this.chainTail(internalTable.id, relation.id, entityManager);
      const userGivenName = payload.name?.trim();

      const migration = entityManager.create(InternalTableMigration, {
        internalTableId: internalTable.id,
        sequence: String(sequence),
        parentMigrationId,
        branchId: relation.branchId,
        kind: 'raw_sql',
        payload,
        name: (userGivenName || 'Raw SQL migration').slice(0, 120),
        description: payload.description?.trim() || null,
        resultingSchema: await preferDefaultBranchParents(entityManager, resultingSchema),
        revertsMigrationId,
        tooljetVersion: globalThis.TOOLJET_VERSION || null,
        createdBy: (RequestContext.currentContext?.req as any)?.user?.id ?? null,
      });
      await entityManager.save(migration);

      await entityManager.save(
        entityManager.create(InternalTableMigrationApplication, {
          migrationId: migration.id,
          relationId: relation.id,
          appliedAt: new Date(),
        })
      );
      await this.markUnsynced(relation, entityManager);

      return migration;
    };

    if (manager) return write(manager);
    return this.manager.transaction((transactionManager) => write(transactionManager));
  }

  /**
   * The two facts every insert needs: the next `sequence` and the chain tip to
   * stamp as `parent_migration_id`. `sequence` is a timestamp, not a counter - `now()` wins whenever it is
   * already past the workspace's highest recorded sequence, `max + 1` when it isn't: several migrations in one
   * request, or lines pulled from an instance whose clock runs ahead. The highest is taken over every table,
   * dropped ones included, because a pull replays tables in one common order: a new change has to come after
   * everything it was made on top of, another table's changes too.
   *
   * The parent is the latest migration run, or still running, on the relation being authored on.
   */
  private async chainTail(
    internalTableId: string,
    relationId: string,
    entityManager: EntityManager
  ): Promise<Pick<InternalTableMigration, 'sequence' | 'parentMigrationId'>> {
    const [highestRow] = await entityManager.query(
      `SELECT m.sequence
         FROM internal_table_migrations m
         JOIN internal_tables it ON it.id = m.internal_table_id
        WHERE it.organization_id = (SELECT organization_id FROM internal_tables WHERE id = $1)
        ORDER BY m.sequence DESC LIMIT 1`,
      [internalTableId]
    );
    const [tip] = await entityManager.query(
      `SELECT m.id
         FROM internal_table_migrations m
         JOIN internal_table_migration_applications a ON a.migration_id = m.id
        WHERE m.internal_table_id = $1 AND a.relation_id = $2
        ORDER BY m.sequence DESC, m.id DESC LIMIT 1`,
      [internalTableId, relationId]
    );
    const highest = highestRow ? Number(highestRow.sequence) : 0;
    const now = Date.now();
    return {
      sequence: (now > highest ? now : highest + 1).toString(),
      parentMigrationId: tip ? tip.id : null,
    };
  }

  /**
   * Introspects the relation and writes what it found as this migration's resulting_schema,
   * marking the application applied in the same pair of writes. Looks the owning internal table up
   * by id rather than taking it as a parameter - drop_table's confirmation runs after the registry row
   * is already soft-deleted, so the lookup has to tolerate that.
   */
  async confirm(
    migration: InternalTableMigration | null,
    relation: InternalTableRelation,
    tjdbQueryRunner: QueryRunner,
    manager?: EntityManager
  ): Promise<void> {
    // The three foreign-key ops pass null during replay - their own bookkeeping is
    // applications-only against the real source migrations, so there's no migration row here to
    // confirm. See AGENTS.md on why those three own their transaction and this argument.
    if (!migration) return;

    const appManager = manager ?? this.manager;
    const internalTable = await appManager.findOne(InternalTable, {
      where: { id: migration.internalTableId },
      withDeleted: true,
    });
    const schema = findTenantSchema(internalTable.organizationId);
    const columnNames = relation.configurations?.columns?.column_names ?? {};
    const resultingSchema = await preferDefaultBranchParents(
      appManager,
      await buildTableSchemaSnapshot(tjdbQueryRunner, schema, relation.id, columnNames)
    );

    const updated = await appManager.update(
      InternalTableMigration,
      { id: migration.id },
      { resultingSchema: resultingSchema as any }
    );
    // adjudicatePending's grace window can still lose this race on a long enough DDL - refuse to
    // silently accept it: a no-op update here means discard() already deleted this row out from
    // under a DDL that has now, in fact, succeeded. The column exists, nothing records it.
    if (!updated.affected) {
      throw new InternalServerErrorException(`Migration ${migration.id} was discarded while its DDL was still running`);
    }
    await appManager.update(
      InternalTableMigrationApplication,
      { migrationId: migration.id, relationId: relation.id },
      { appliedAt: new Date() }
    );
  }

  /**
   * Removes the migration row for a migration that never actually happened. Its application row is
   * not deleted explicitly - `migration_id` has ON DELETE CASCADE onto this table (migration A's
   * createMigrationApplicationsTable), so one delete removes both atomically. Deleting the
   * application row first would leave a window where a crash after it but before the migration
   * delete leaves the migration row orphaned and permanently invisible to adjudicatePending, which
   * only discovers pending candidates through application rows. Never wraps or swallows what it's
   * given - callers invoke this from a DDL catch block and must go on to rethrow the real Postgres
   * error, not whatever this cleanup itself produces.
   */
  async discard(
    migration: InternalTableMigration | null,
    relation: InternalTableRelation,
    manager?: EntityManager
  ): Promise<void> {
    if (!migration) return;

    // `relation` is unused here - kept for symmetry with confirm()'s signature, which every call
    // site already has both arguments in hand for.
    await (manager ?? this.manager).delete(InternalTableMigration, { id: migration.id });
  }

  /**
   * One pending application row per migration against `relation`. Migrations already exist -
   * this records only that they are being applied here (a replay), never a new migration row.
   * `ON CONFLICT DO NOTHING` on `(migration_id, relation_id)` makes a retry after a crash safe:
   * rows this call already inserted before the crash are left as-is rather than failing the
   * unique constraint.
   */
  async recordApplications(
    migrationIds: string[],
    relation: InternalTableRelation,
    manager?: EntityManager
  ): Promise<void> {
    if (!migrationIds.length) return;
    await (manager ?? this.manager).query(
      `INSERT INTO internal_table_migration_applications (migration_id, relation_id, applied_at)
       SELECT unnest($1::uuid[]), $2, NULL
       ON CONFLICT (migration_id, relation_id) DO NOTHING`,
      [migrationIds, relation.id]
    );
  }

  /**
   * Records migrations whose changes are committed as applied, also when another request discarded the
   * row recordApplications made: the change is there either way. Never touches `resulting_schema` -
   * that is authoring-time truth, written once when a migration is first confirmed against the
   * relation it was authored on, and a replay is not an authoring event.
   */
  async confirmApplications(
    migrationIds: string[],
    relation: InternalTableRelation,
    manager?: EntityManager
  ): Promise<void> {
    if (!migrationIds.length) return;
    await (manager ?? this.manager).query(
      `INSERT INTO internal_table_migration_applications (migration_id, relation_id, applied_at)
       SELECT unnest($1::uuid[]), $2, $3
       ON CONFLICT (migration_id, relation_id) DO UPDATE SET applied_at = EXCLUDED.applied_at`,
      [migrationIds, relation.id, new Date()]
    );
  }

  /**
   * Removes the pending rows recorded above on a failed replay. Never deletes a migration - the
   * migrations being replayed already exist and are untouched by a replay failing.
   */
  async discardApplications(
    migrationIds: string[],
    relation: InternalTableRelation,
    manager?: EntityManager
  ): Promise<void> {
    if (!migrationIds.length) return;
    await (manager ?? this.manager).delete(InternalTableMigrationApplication, {
      migrationId: In(migrationIds),
      relationId: relation.id,
      appliedAt: IsNull(),
    });
  }

  /**
   * How long a pending row is left alone before adjudicatePending will touch it at all. Closes a
   * cross-request race the same-request problem above doesn't cover: request A commits record()
   * for a migration, then - before A's own DDL has run - request B touches the same relation and
   * calls adjudicatePending. Without a grace window B's predicate sees "DDL hasn't happened" and
   * discards A's migration as if it had crashed; A's DDL then succeeds and A's own confirm() call
   * becomes a silent no-op update against a row discard() already deleted, permanently losing that
   * migration from the chain even though its DDL is genuinely applied. A few seconds is enough to
   * outlast any single request's record()-to-confirm() gap without meaningfully delaying real
   * crash recovery, which only ever runs "the next time someone touches this relation" - anywhere
   * from seconds to days later.
   */
  private static readonly ADJUDICATION_GRACE_WINDOW = '1 minute';

  /**
   * Crash recovery: resolves every application still pending against this relation by asking each
   * migration's own recorded request whether the live table now matches it. One introspection
   * covers every pending row, since they are all being judged against the same current shape.
   *
   * Rows younger than ADJUDICATION_GRACE_WINDOW are skipped entirely - left pending, neither
   * confirmed nor discarded - on the assumption that whichever request just recorded them is still
   * running and will confirm or discard them itself. Compared in SQL against the database's own
   * `now()`, not `Date.now()`: this runs across requests/processes, where the wall-clock skew between
   * this process and whichever one is mid-flight would defeat an in-memory comparison.
   */
  async adjudicatePending(
    internalTable: InternalTable,
    relation: InternalTableRelation,
    manager?: EntityManager
  ): Promise<void> {
    const appManager = manager ?? this.manager;
    const pendingApplications = await appManager.find(InternalTableMigrationApplication, {
      where: { relationId: relation.id, appliedAt: IsNull() },
    });
    if (!pendingApplications.length) return;

    const eligibleIds: string[] = (
      await appManager.query(
        `SELECT id FROM internal_table_migrations
         WHERE id = ANY($1) AND created_at <= now() - $2::interval`,
        [
          pendingApplications.map((application) => application.migrationId),
          TooljetDbMigrationRecorderService.ADJUDICATION_GRACE_WINDOW,
        ]
      )
    ).map((row: Pick<InternalTableMigration, 'id'>) => row.id);
    if (!eligibleIds.length) return;

    const pendingMigrations = await appManager.find(InternalTableMigration, {
      where: { id: In(eligibleIds) },
      order: { sequence: 'ASC', id: 'ASC' },
    });

    const schema = findTenantSchema(internalTable.organizationId);
    const columnNames = relation.configurations?.columns?.column_names ?? {};
    const tjdbQueryRunner = this.tooljetDbManager.connection.createQueryRunner();
    await tjdbQueryRunner.connect();
    try {
      const snapshot = await buildTableSchemaSnapshot(tjdbQueryRunner, schema, relation.id, columnNames);
      // A replayed removal can't be told from one that had nothing to remove yet while an earlier line hasn't run.
      let allEarlierRan = eligibleIds.length === pendingApplications.length;

      for (const migration of pendingMigrations) {
        const payload = migration.payload as StructuredMigrationPayload;
        const predicate = ADJUDICATION_PREDICATES[payload?.action];
        const removesKey =
          payload?.action === 'delete_foreign_key' ||
          payload?.action === 'update_foreign_key' ||
          !!(payload?.action === 'edit_column' && payload.request.foreign_key_id_to_delete);
        let matches: boolean | undefined;
        if (migration.kind === 'baseline') {
          matches = baselineHasRun(migration.resultingSchema as TableSchemaSnapshot, snapshot);
        } else if (removesKey) {
          matches = await this.keyRemovalHasRun(migration, snapshot, internalTable, relation, appManager);
          if (matches && migration.resultingSchema !== null && !allEarlierRan) matches = undefined;
        } else {
          matches = !!predicate?.(payload.request, snapshot);
        }
        if (!matches) allEarlierRan = false;
        // The table can't say whether a change made here ran. A replayed one is discarded below and runs again.
        if (matches === undefined && migration.resultingSchema === null) continue;

        // A non-null resulting_schema means this migration was already confirmed once (or, for a
        // baseline row, never pending in the first place) - so the pending row in front of us is a
        // replay application, not this migration's own authoring. Route through the applications
        // API: only the application row is touched, never the migration or its resulting_schema,
        // which is authoring-time truth a replay must never write.
        if (migration.resultingSchema !== null) {
          if (matches) {
            // A guess from the table's shape: whoever ran the change may have discarded the row since, because it failed.
            await appManager.update(
              InternalTableMigrationApplication,
              { migrationId: migration.id, relationId: relation.id, appliedAt: IsNull() },
              { appliedAt: new Date() }
            );
          } else {
            await this.discardApplications([migration.id], relation, manager);
          }
          continue;
        }

        if (matches) {
          try {
            await this.confirm(migration, relation, tjdbQueryRunner, manager);
          } catch (error) {
            // confirm() throws when its update affects 0 rows - meaning this exact migration was
            // deleted between the `pendingMigrations` read above and this call. That's not always
            // the bug confirm()'s own guard exists to catch: a concurrent adjudicatePending run on
            // the same relation reaches the same verdict independently, and whichever one gets
            // here second finds nothing left to update. Confirm the row is simply gone (already
            // resolved by that peer) before treating this as the real divergence confirm() means to
            // surface - still gone means nothing more for this recovery pass to do here.
            if (!(await appManager.findOne(InternalTableMigration, { where: { id: migration.id } }))) continue;
            throw error;
          }
        } else {
          await this.discard(migration, relation, manager);
        }
      }
    } finally {
      await tjdbQueryRunner.release();
    }
  }

  /**
   * Whether a line that removes or changes a key has run, judged by the key's parent and columns: the constraint name
   * it was recorded with is not this table's. Undefined when the table can't say.
   */
  private async keyRemovalHasRun(
    migration: InternalTableMigration,
    snapshot: TableSchemaSnapshot,
    internalTable: InternalTable,
    relation: InternalTableRelation,
    appManager: EntityManager
  ): Promise<boolean | undefined> {
    const earlier = (await appManager.find(InternalTableMigration, { where: { internalTableId: internalTable.id } }))
      .filter((line) => line.resultingSchema !== null && compareMigrationOrder(line, migration) < 0)
      .sort(compareMigrationOrder);
    const lines = [...earlier, migration];
    const parents = await findForeignKeyParents(
      appManager,
      internalTable.organizationId,
      [...lines.map((line) => line.resultingSchema as TableSchemaSnapshot | null), snapshot].flatMap(
        (schema) => schema?.foreign_keys?.map((key) => key.referenced_table) ?? []
      ),
      relation.branchId
    );
    const coRelationIdOf = (id: string) => parentCoRelationId(id, parents);
    const [removed] = foreignKeyHistory(lines.map((line) => keyHistoryLine(line, coRelationIdOf))).get(
      migration.id
    ).removed;
    if (!removed) return undefined;

    const { action, request, removes } = migration.payload as StructuredMigrationPayload;
    const replacements: RemovedKey[] = action === 'update_foreign_key' ? request.foreign_keys : [];
    const onColumnsOf = (keys: RemovedKey[], key: RemovedKey) =>
      keys.some((other) => sameColumnSet(other.column_names, key.column_names));
    const toParent = snapshot.foreign_keys.filter(
      (key) => coRelationIdOf(key.referenced_table) === removed.referenced_table
    );
    // Recorded on this table by the request still pending, so the columns it names are this table's.
    const ownLine = migration.resultingSchema === null;

    if (onColumnsOf(toParent, removed)) {
      // A change on the same columns reads the same either way. Its own line is confirmed before the change commits.
      return !ownLine && onColumnsOf(replacements, removed) ? undefined : false;
    }
    if (!(ownLine && removes) && toParent.some((key) => !onColumnsOf(replacements, key))) return undefined;
    if (action === 'update_foreign_key') return replacements.every((key) => foreignKeyMatches(snapshot, key));
    return action === 'edit_column' ? ADJUDICATION_PREDICATES.edit_column(request, snapshot) : true;
  }
}
