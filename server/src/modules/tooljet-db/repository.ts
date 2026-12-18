import { App } from '@entities/app.entity';
import { InternalTable } from '@entities/internal_table.entity';
import { Injectable } from '@nestjs/common';
import { isEmpty } from 'lodash';
import { DataSource, EntityManager, In, Repository } from 'typeorm';

// Shared by findTables and apps/util.service.ts - a join_tables query references a table through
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

  /**
   * Every environment's relation of a table on the default branch - one physical table each. A
   * table promoted past development has several, and a foreign key into any of them blocks its drop.
   * Duplicated here rather than depending on the resolver service so this repository - and every
   * caller of the drop - stays free of a constructor dependency on it; the branch predicate
   * is the same one `resolveBranch` applies. Empty if the table has no relation yet.
   */
  async findRelationIds(organizationId: string, internalTableId: string, manager?: EntityManager): Promise<string[]> {
    const rows: { id: string }[] = await (manager ?? this.dataSource.manager).query(
      `SELECT rel.id
       FROM internal_table_relations rel
       INNER JOIN app_environments env ON env.id = rel.environment_id
       INNER JOIN organization_git_sync_branches wb ON wb.id = rel.branch_id AND wb.is_default = true
       WHERE rel.internal_table_id = $1 AND env.organization_id = $2 AND wb.organization_id = $2
       ORDER BY env.priority ASC`,
      [internalTableId, organizationId]
    );
    return rows.map((row) => row.id);
  }
}
