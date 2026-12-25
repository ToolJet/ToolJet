import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * Set once a pull has finished a history that ends in the table's drop: what is left above development is then what
 * git no longer has. A drop alone doesn't say so, as git's history may create the table again.
 */
export class AddDroppedInGitToInternalTableRelations1798190040000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasColumn('internal_table_relations', 'dropped_in_git')) return;
    await queryRunner.addColumn(
      'internal_table_relations',
      new TableColumn({ name: 'dropped_in_git', type: 'boolean', isNullable: false, default: false })
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropColumn('internal_table_relations', 'dropped_in_git');
  }
}
