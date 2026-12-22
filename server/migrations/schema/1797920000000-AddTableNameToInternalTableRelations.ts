import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * The name a table keeps in an environment while a rename made below it is not promoted yet.
 * NULL means internal_tables.table_name, which stays the development name - so no backfill, and
 * an image from before this column still works.
 */
export class AddTableNameToInternalTableRelations1797920000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasColumn('internal_table_relations', 'table_name')) return;
    await queryRunner.addColumn(
      'internal_table_relations',
      new TableColumn({ name: 'table_name', type: 'character varying', isNullable: true })
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropColumn('internal_table_relations', 'table_name');
  }
}
