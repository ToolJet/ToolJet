import { InternalTableMigration } from '@entities/internal_table_migration.entity';
import { referencedTablesOf } from '@modules/tooljet-db/services/tooljet-db-promote.service';

const migration = (kind: InternalTableMigration['kind'], payload: unknown, resultingSchema: unknown = null) =>
  ({ kind, payload, resultingSchema }) as unknown as InternalTableMigration;

const fk = (columns: string[], parent: string) => ({
  name: `fk_${columns.join('_')}`,
  column_names: columns,
  referenced_table: parent,
  referenced_column_names: ['id'],
});
const requestKey = (columns: string[], parentName: string) => ({
  column_names: columns,
  referenced_table_name: parentName,
  referenced_column_names: ['id'],
});
const schema = (foreignKeys: ReturnType<typeof fk>[]) => ({
  columns: [],
  primary_key: [],
  unique_constraints: [],
  indexes: [],
  foreign_keys: foreignKeys,
});

describe('referencedTablesOf', () => {
  it('should collect the relations foreign keys were bound to, whatever the request names them', () => {
    const migrations = [
      migration(
        'structured',
        {
          action: 'create_table',
          request: { foreign_keys: [requestKey(['p_id'], 'old_name'), requestKey(['o_id'], 'owner')] },
        },
        schema([fk(['p_id'], 'rel-parent'), fk(['o_id'], 'rel-owner')])
      ),
      migration(
        'structured',
        { action: 'create_foreign_key', request: { foreign_keys: [requestKey(['p_id'], 'old_name')] } },
        schema([fk(['p_id'], 'rel-parent')])
      ),
    ];

    expect(referencedTablesOf(migrations)).toEqual({
      relationIds: ['rel-parent', 'rel-owner'],
      coRelationIds: [],
      tableNames: [],
    });
  });

  it('should collect co_relation_ids from the refs of baseline and raw SQL migrations', () => {
    const migrations = [
      migration('baseline', { ddl: 'CREATE TABLE {{self}} ()', refs: { ref_1: 'co-1' } }),
      migration('raw_sql', { sql: 'SELECT 1', refs: { a: 'co-2', b: 'co-1' } }),
    ];

    expect(referencedTablesOf(migrations)).toEqual({
      relationIds: [],
      coRelationIds: ['co-1', 'co-2'],
      tableNames: [],
    });
  });

  it('should collect the co_relation_id a raw SQL migration recorded for a {{table.<name>}} reference, not the name', () => {
    const migrations = [
      migration('raw_sql', {
        sql: 'ALTER TABLE "{{self}}" ADD FOREIGN KEY (p) REFERENCES "{{table.parent}}"(id)',
        refs: { 'table.parent': 'co-parent' },
      }),
    ];

    expect(referencedTablesOf(migrations)).toEqual({ relationIds: [], coRelationIds: ['co-parent'], tableNames: [] });
  });

  it('should fall back to the table name for a raw SQL migration recorded before its {{table.<name>}} references were listed', () => {
    const migrations = [
      migration('raw_sql', {
        sql: 'ALTER TABLE "{{self}}" ADD FOREIGN KEY (p) REFERENCES "{{table.parent}}"(id); SELECT "{{table.parent}}", "{{table.owner}}"',
        refs: {},
      }),
    ];

    expect(referencedTablesOf(migrations)).toEqual({
      relationIds: [],
      coRelationIds: [],
      tableNames: ['parent', 'owner'],
    });
  });

  it('should report nothing for migrations that reference no other table', () => {
    const migrations = [
      migration('structured', { action: 'add_column', request: { column: { column_name: 'title' } } }, schema([])),
      migration('structured', { action: 'delete_foreign_key', request: { foreign_key_id: 'fk-1' } }, schema([])),
      migration('raw_sql', { sql: 'SELECT 1' }),
    ];

    expect(referencedTablesOf(migrations)).toEqual({ relationIds: [], coRelationIds: [], tableNames: [] });
  });
});
