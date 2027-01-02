import { App } from '@entities/app.entity';
import { InternalTable } from '@entities/internal_table.entity';
import { Injectable } from '@nestjs/common';
import { isEmpty } from 'lodash';
import { Brackets, DataSource, EntityManager, In, Repository } from 'typeorm';
import { findTenantSchema, tableNamesInSqlQuery } from 'src/helpers/tooljet_db.helper';
import { APP_TYPES } from '@modules/apps/constants';
import { liveOnBranchSql, resolveTjdbBranch } from './helpers/branch-scope';
import {
  LibraryExportSnapshot,
  snapshotTooljetDbTableIds,
  snapshotTooljetDbTableNames,
} from '@modules/data-queries/library/library-export.util';

// Shared between findTables and findDependents - a join_tables query references a table through
// the joined table itself and through either side of each join condition, three depths plus
// arrays. Duplicated at apps/util.service.ts:1496; do not add a third copy.
export function addTablesInJoinOperation(uniqTableIds: Set<string>, joinOptions: Record<string, any>[]): void {
  if (isEmpty(joinOptions)) return;

  joinOptions.forEach((join) => {
    const { table, conditions } = join;

    if (table) uniqTableIds.add(table);
    conditions?.conditionsList?.forEach((condition) => {
      const { leftField, rightField } = condition;
      if (leftField?.table) uniqTableIds.add(leftField.table);
      if (rightField?.table) uniqTableIds.add(rightField.table);
    });
  });
}

export const MAX_DEPENDENTS = 50;

export interface TableDependent {
  id: string;
  name: string;
  type: string;
  queries: { id: string; name: string }[];
}

export interface ForeignKeyDependent {
  id: string;
  name: string;
}

@Injectable()
export class InternalTableRepository extends Repository<InternalTable> {
  constructor(private dataSource: DataSource) {
    super(App, dataSource.createEntityManager());
  }

  async findExistingIds(ids: string[], organizationId: string): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    const tables = await this.dataSource
      .getRepository(InternalTable)
      .find({ where: { id: In(ids), organizationId }, select: ['id'] });
    return new Set(tables.map(({ id }) => id));
  }

  async findTables(appId: string): Promise<{ table_id: string }[]> {
    const tooljetDbDataQueries = await this.dataSource
      .getRepository('data_queries')
      .createQueryBuilder('data_queries')
      .innerJoin('data_sources', 'data_sources', 'data_queries.data_source_id = data_sources.id')
      .innerJoin('app_versions', 'app_versions', 'app_versions.id = data_queries.app_version_id')
      .where('app_versions.app_id = :appId', { appId })
      .andWhere('data_sources.kind = :kind', { kind: 'tooljetdb' })
      .getMany();

    const uniqTableIds = new Set<string>();
    tooljetDbDataQueries.forEach((dq) => {
      if (dq.options?.table_id) uniqTableIds.add(dq.options.table_id);
      if (dq.options?.operation === 'join_tables')
        addTablesInJoinOperation(uniqTableIds, dq.options?.join_table?.joins || []);
    });

    return [...uniqTableIds].map((table_id) => ({ table_id }));
  }

  /** Every name the table goes by on the branch: its development name plus any a higher environment still has. */
  async findTableNames(organizationId: string, tableId: string): Promise<string[]> {
    const branch = await resolveTjdbBranch(this.dataSource.manager, organizationId);
    const rows: { name: string }[] = await this.dataSource.query(
      `SELECT DISTINCT COALESCE(r.table_name, it.table_name) AS name
         FROM internal_tables it
         LEFT JOIN internal_table_relations r
           ON r.internal_table_id = it.id AND r.branch_id = $3 AND r.dropped_at IS NULL
        WHERE it.id = $1 AND it.organization_id = $2
          AND ${liveOnBranchSql('$3', '$4')}`,
      [tableId, organizationId, branch.id, branch.isDefault]
    );
    return rows.map((row) => row.name);
  }

  /**
   * Apps (front-end, workflow, or module - same `apps` table, same query) with a query in any
   * version referencing `tableId`, org-wide, and on the default branch Query Library queries too. A floor, not a
   * ceiling:
   * only finds *query* references (`options.table_id`, a join condition, or a SQL-mode query naming
   * the table), so a table id hardcoded in a RunJS query is invisible here.
   *
   * `data_queries.options` is `json`, not `jsonb` - no containment operator, no GIN index - so this
   * prefilters in SQL with a `LIKE` on the id's text form (a v4 uuid substring cannot collide
   * accidentally) and verifies the exact reference in JS with the same walker `findTables` uses,
   * rather than re-deriving the join-condition-scraping logic against SQL. SQL-mode queries name
   * the table instead of holding its id, so they are prefiltered by a case-insensitive `LIKE` on the
   * name (over-matches, then `tableNamesInSqlQuery` verifies) and matched exactly, as the query
   * runner resolves them.
   */
  async findDependents(
    tableId: string,
    organizationId: string
  ): Promise<{ count: number; dependents: TableDependent[] }> {
    const table = await this.dataSource
      .getRepository(InternalTable)
      .findOne({ where: { id: tableId, organizationId }, select: ['id'] });
    const tableNames = table ? await this.findTableNames(organizationId, tableId) : [];
    const branch = await resolveTjdbBranch(this.dataSource.manager, organizationId);

    const rows = await this.dataSource
      .getRepository('data_queries')
      .createQueryBuilder('dq')
      .innerJoin('data_sources', 'ds', 'dq.data_source_id = ds.id')
      .innerJoin('app_versions', 'av', 'av.id = dq.app_version_id')
      .innerJoin('apps', 'a', 'a.id = av.app_id')
      .where('ds.kind = :kind', { kind: 'tooljetdb' })
      .andWhere('a.organization_id = :organizationId', { organizationId })
      .andWhere(
        new Brackets((qb) => {
          qb.where('dq.options::text LIKE :tableIdLike', { tableIdLike: `%${tableId}%` });
          tableNames.forEach((name, index) =>
            qb.orWhere(`dq.options->>'operation' = 'sql_execution' AND dq.options::text ILIKE :tableNameLike${index}`, {
              [`tableNameLike${index}`]: `%${name}%`,
            })
          );
        })
      )
      .andWhere('av.is_stub = false')
      // A query reads its own version's branch; workflows always run on the default branch.
      .andWhere(
        `CASE WHEN a.type = :workflowType THEN :isDefault::boolean
              ELSE av.branch_id = :branchId OR (:isDefault::boolean AND av.branch_id IS NULL) END`,
        { workflowType: APP_TYPES.WORKFLOW, isDefault: branch.isDefault, branchId: branch.id }
      )
      .select([
        'dq.id AS dq_id',
        'dq.name AS dq_name',
        'dq.options AS dq_options',
        'a.id AS app_id',
        // apps.name is NULL for front-end apps and modules (metadata lives on app_versions);
        // workflows still keep it on apps.
        `COALESCE(a.name, (
          SELECT av_name.app_name FROM app_versions av_name
          WHERE av_name.app_id = a.id AND av_name.app_name IS NOT NULL
          ORDER BY av_name.created_at DESC LIMIT 1
        )) AS app_name`,
        'a.type AS app_type',
      ])
      .getRawMany();

    const byApp = new Map<string, TableDependent>();
    for (const row of rows) {
      const options = typeof row.dq_options === 'string' ? JSON.parse(row.dq_options) : row.dq_options;
      const referencedTableIds = new Set<string>();
      if (options?.table_id) referencedTableIds.add(options.table_id);
      if (options?.operation === 'join_tables') {
        // The primary table is only in join_table.from.name - join queries have no top-level table_id.
        if (options?.join_table?.from?.name) referencedTableIds.add(options.join_table.from.name);
        addTablesInJoinOperation(referencedTableIds, options?.join_table?.joins || []);
      }
      const namesInSql = tableNamesInSqlQuery(options);
      if (!referencedTableIds.has(tableId) && !tableNames.some((name) => namesInSql.includes(name))) continue;

      if (!byApp.has(row.app_id)) {
        byApp.set(row.app_id, { id: row.app_id, name: row.app_name, type: row.app_type, queries: [] });
      }
      byApp.get(row.app_id).queries.push({ id: row.dq_id, name: row.dq_name });
    }

    // Query Library runs always use the default branch.
    const libraryDependents = branch.isDefault
      ? await this.findLibraryDependents(tableId, tableNames, organizationId)
      : [];
    const dependents = [...byApp.values(), ...libraryDependents];
    return { count: dependents.length, dependents: dependents.slice(0, MAX_DEPENDENTS) };
  }

  /** One entry per library query, listing its live saved versions and drafts that use the table. */
  private async findLibraryDependents(
    tableId: string,
    tableNames: string[],
    organizationId: string
  ): Promise<TableDependent[]> {
    const snapshots: (LibraryExportSnapshot & { id: string; name: string; queryId: string; queryName: string })[] =
      await this.dataSource.query(
        `SELECT s.id, s.name, s.kind, s.options, lq.id AS "queryId", lq.name AS "queryName"
           FROM library_queries lq
           JOIN (SELECT id, library_query_id, name, kind, options FROM library_query_versions WHERE deleted_at IS NULL
                  UNION ALL
                 SELECT id, library_query_id, name, kind, options FROM library_query_drafts WHERE deleted_at IS NULL
                ) s ON s.library_query_id = lq.id
          WHERE lq.organization_id = $1 AND s.kind = 'tooljetdb'
          ORDER BY lq.name, s.name`,
        [organizationId]
      );

    const byQuery = new Map<string, TableDependent>();
    for (const snapshot of snapshots) {
      if (
        !snapshotTooljetDbTableIds([snapshot]).includes(tableId) &&
        !snapshotTooljetDbTableNames([snapshot]).some((name) => tableNames.includes(name))
      )
        continue;

      const { queryId, queryName } = snapshot;
      if (!byQuery.has(queryId)) {
        byQuery.set(queryId, { id: queryId, name: queryName, type: 'library-query', queries: [] });
      }
      byQuery.get(queryId).queries.push({ id: snapshot.id, name: snapshot.name });
    }
    return [...byQuery.values()];
  }

  /**
   * Every environment's live relation of a table on the branch - one physical table each. A table
   * promoted past development has several, and a foreign key into any of them blocks its drop.
   * Empty if the table has no relation there.
   */
  async findRelationIds(organizationId: string, internalTableId: string, manager?: EntityManager): Promise<string[]> {
    const entityManager = manager ?? this.dataSource.manager;
    const branch = await resolveTjdbBranch(entityManager, organizationId);
    const rows: { id: string }[] = await entityManager.query(
      `SELECT rel.id
       FROM internal_table_relations rel
       INNER JOIN app_environments env ON env.id = rel.environment_id
       WHERE rel.internal_table_id = $1 AND env.organization_id = $2 AND rel.branch_id = $3 AND rel.dropped_at IS NULL
       ORDER BY env.priority ASC`,
      [internalTableId, organizationId, branch.id]
    );
    return rows.map((row) => row.id);
  }

  /**
   * TJDB tables holding a live Postgres foreign key into any of `relationIds` (this table's
   * physical relations, one per environment) - the case this repository's own `findDependents` cannot see,
   * since it lives in `pg_constraint`, not `data_queries`. A physical table is named by relation
   * uuid, never the logical table name, so
   * each `pg_constraint` hit is mapped back through `internal_table_relations` -> `internal_tables`
   * to a human-readable `{ id, name }`. Self-references (`conrelid = confrelid`) are excluded - a
   * table's own foreign key onto itself must never block its own drop.
   *
   * `tooljetDbManager` is required: the physical tables and `pg_constraint` this introspects live in
   * the tooljetDb Postgres connection, a different database entirely from the one this repository's
   * own `dataSource` (App-side entities) talks to. Both callers already hold this manager (`this.
   * tooljetDbManager`, injected via `@InjectEntityManager('tooljetDb')`); it is not repeated here.
   */
  async findForeignKeyDependents(
    organizationId: string,
    relationIds: string[],
    tooljetDbManager: EntityManager
  ): Promise<ForeignKeyDependent[]> {
    if (!relationIds.length) return [];
    const schema = findTenantSchema(organizationId);
    const referencing: { relname: string }[] = await tooljetDbManager.query(
      `SELECT DISTINCT t.relname
       FROM pg_constraint c
       INNER JOIN pg_class rt ON rt.oid = c.confrelid
       INNER JOIN pg_namespace n ON n.oid = rt.relnamespace
       INNER JOIN pg_class t ON t.oid = c.conrelid
       WHERE c.contype = 'f' AND n.nspname = $1 AND rt.relname = ANY($2) AND c.conrelid <> c.confrelid`,
      [schema, relationIds]
    );
    if (!referencing.length) return [];

    const referencingRelationIds = referencing.map((row) => row.relname);
    const rows = await this.dataSource
      .createQueryBuilder()
      .select(['it.id AS id', 'COALESCE(relation.table_name, it.table_name) AS name'])
      .from('internal_table_relations', 'relation')
      .innerJoin('internal_tables', 'it', 'it.id = relation.internal_table_id')
      .innerJoin('app_environments', 'environment', 'environment.id = relation.environment_id')
      .where('relation.id::text IN (:...referencingRelationIds)', { referencingRelationIds })
      .andWhere('it.organization_id = :organizationId', { organizationId })
      .andWhere('it.deleted_at IS NULL')
      .andWhere('relation.dropped_at IS NULL')
      .orderBy('environment.priority', 'ASC')
      .getRawMany();

    // A table is named once, by its lowest environment: a rename reaches the higher ones only on promote.
    const byId = new Map<string, ForeignKeyDependent>();
    for (const row of rows) if (!byId.has(row.id)) byId.set(row.id, { id: row.id, name: row.name });
    return [...byId.values()];
  }
}
