import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * A drop removes a table from one git branch only, so the tombstone lives on the branch's relations.
 * internal_tables.deleted_at is set once no branch has the table.
 */
export class AddDroppedAtToInternalTableRelations1798000000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasColumn('internal_table_relations', 'dropped_at')) return;
    await queryRunner.addColumn(
      'internal_table_relations',
      new TableColumn({ name: 'dropped_at', type: 'timestamp with time zone', isNullable: true })
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropColumn('internal_table_relations', 'dropped_at');
  }
}
