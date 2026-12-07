import { foreignKeyParentRelationIds, matchRecordedForeignKeys } from '@modules/tooljet-db/helpers/foreign-key-parents';
import type { TableSchemaSnapshot } from '@modules/tooljet-db/helpers/table-schema-snapshot';
import type { InternalTableMigration } from '@entities/internal_table_migration.entity';

// A migration stores its foreign key's parent by display name, which can change. The snapshot taken right
// after the migration ran holds the relation Postgres actually bound the key to.
describe('foreign key parents of a recorded migration', () => {
  const snapshot = (foreignKeys: TableSchemaSnapshot['foreign_keys']): TableSchemaSnapshot => ({
    columns: [],
    primary_key: [],
    unique_constraints: [],
    indexes: [],
    foreign_keys: foreignKeys,
  });
  const fk = (name: string, columns: string[], parent: string, parentColumns = ['id']) => ({
    name,
    column_names: columns,
    referenced_table: parent,
    referenced_column_names: parentColumns,
  });
  const request = (columns: string[], parentName: string, parentColumns = ['id']) => ({
    column_names: columns,
    referenced_table_name: parentName,
    referenced_column_names: parentColumns,
    on_delete: 'CASCADE',
  });

  describe('matchRecordedForeignKeys', () => {
    it('returns the relation the key was bound to, whatever name the request carries', () => {
      const matched = matchRecordedForeignKeys(
        [request(['b_id'], 'old_parent_name')],
        snapshot([fk('c1', ['b_id'], 'rel-b')])
      );
      expect(matched).toEqual([{ request: request(['b_id'], 'old_parent_name'), referencedRelationId: 'rel-b' }]);
    });

    it('matches several keys of one migration independently', () => {
      const matched = matchRecordedForeignKeys(
        [request(['a_id'], 'a'), request(['b_id'], 'b')],
        snapshot([fk('c1', ['b_id'], 'rel-b'), fk('c2', ['a_id'], 'rel-a')])
      );
      expect(matched.map((match) => match.referencedRelationId)).toEqual(['rel-a', 'rel-b']);
    });

    it('tells composite keys apart by column order', () => {
      const matched = matchRecordedForeignKeys(
        [request(['x', 'y'], 'p', ['a', 'b'])],
        snapshot([fk('c1', ['y', 'x'], 'rel-wrong', ['b', 'a']), fk('c2', ['x', 'y'], 'rel-right', ['a', 'b'])])
      );
      expect(matched[0].referencedRelationId).toBe('rel-right');
    });

    it('resolves a key that references its own table', () => {
      const matched = matchRecordedForeignKeys(
        [request(['parent_id'], 'self')],
        snapshot([fk('c1', ['parent_id'], 'rel-self')])
      );
      expect(matched[0].referencedRelationId).toBe('rel-self');
    });

    it('accepts the same key twice when both point at one parent', () => {
      const matched = matchRecordedForeignKeys(
        [request(['b_id'], 'b')],
        snapshot([fk('c1', ['b_id'], 'rel-b'), fk('c2', ['b_id'], 'rel-b')])
      );
      expect(matched[0].referencedRelationId).toBe('rel-b');
    });

    it('fails when the snapshot has no such key, instead of falling back to the name', () => {
      expect(() => matchRecordedForeignKeys([request(['b_id'], 'b')], snapshot([]))).toThrow(/b_id/);
      expect(() => matchRecordedForeignKeys([request(['b_id'], 'b')], null)).toThrow(/b_id/);
    });

    it('fails when two keys on the same columns point at different parents', () => {
      expect(() =>
        matchRecordedForeignKeys(
          [request(['b_id'], 'b')],
          snapshot([fk('c1', ['b_id'], 'rel-1'), fk('c2', ['b_id'], 'rel-2')])
        )
      ).toThrow(/ambiguous/i);
    });

    it('returns nothing for a migration with no foreign keys', () => {
      expect(matchRecordedForeignKeys([], snapshot([]))).toEqual([]);
    });
  });

  describe('foreignKeyParentRelationIds', () => {
    const migration = (overrides: Partial<InternalTableMigration>) => overrides as InternalTableMigration;

    it('reads the parents of a structured migration from its own snapshot', () => {
      const structured = migration({
        kind: 'structured',
        payload: { action: 'create_table', request: { foreign_keys: [request(['b_id'], 'renamed_since')] } },
        resultingSchema: snapshot([fk('c1', ['b_id'], 'rel-b')]),
      });
      expect(foreignKeyParentRelationIds(structured)).toEqual(['rel-b']);
    });

    it('is empty for a structured migration without foreign keys', () => {
      const structured = migration({
        kind: 'structured',
        payload: { action: 'drop_column', request: {} },
        resultingSchema: snapshot([]),
      });
      expect(foreignKeyParentRelationIds(structured)).toEqual([]);
    });

    it('is empty for baseline and raw sql migrations, which carry refs by co_relation_id instead', () => {
      expect(foreignKeyParentRelationIds(migration({ kind: 'baseline', payload: { refs: { t: 'co-1' } } }))).toEqual(
        []
      );
      expect(foreignKeyParentRelationIds(migration({ kind: 'raw_sql', payload: { refs: { t: 'co-1' } } }))).toEqual([]);
    });
  });
});
