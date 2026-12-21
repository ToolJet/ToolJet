// migration-lint: allow-destructive the unique and check constraints are on pinned_items, a table this migration creates
// The foreign keys to existing tables and the indexes on apps and folders are added in the data phase
// (AddDashboardV2ForeignKeysAndIndexes): each one locks a table old pods still write to.
import { MigrationInterface, QueryRunner, Table, TableIndex } from 'typeorm';

export class CreateDashboardV2Tables1791000000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.createTable(
      new Table({
        name: 'user_app_activity',
        columns: [
          { name: 'user_id', type: 'uuid', isPrimary: true },
          { name: 'app_id', type: 'uuid', isPrimary: true },
          { name: 'branch_id', type: 'uuid', isPrimary: true },
          { name: 'last_viewed_at', type: 'timestamp', isNullable: true },
          { name: 'last_edited_at', type: 'timestamp', isNullable: true },
        ],
      })
    );

    await queryRunner.createTable(
      new Table({
        name: 'pinned_items',
        columns: [
          { name: 'id', type: 'uuid', isPrimary: true, default: 'gen_random_uuid()' },
          { name: 'user_id', type: 'uuid' },
          { name: 'branch_id', type: 'uuid' },
          { name: 'app_id', type: 'uuid', isNullable: true },
          { name: 'folder_id', type: 'uuid', isNullable: true },
          { name: 'position', type: 'int' },
          { name: 'pinned_at', type: 'timestamp', default: 'now()' },
        ],
        checks: [{ name: 'chk_pinned_items_one_resource', expression: 'num_nonnulls(app_id, folder_id) = 1' }],
        uniques: [
          { name: 'uq_pinned_items_user_branch_app', columnNames: ['user_id', 'branch_id', 'app_id'] },
          { name: 'uq_pinned_items_user_branch_folder', columnNames: ['user_id', 'branch_id', 'folder_id'] },
        ],
      })
    );

    await queryRunner.createIndex(
      'user_app_activity',
      new TableIndex({ name: 'idx_user_app_activity_app_branch_edited', columnNames: ['app_id', 'branch_id', 'last_edited_at'] })
    );
    // No folder_apps index: its branch_id comes from a data migration, which runs after all schema migrations.
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS idx_folders_organization_id_type`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_apps_organization_id_type`);
    await queryRunner.dropTable('pinned_items');
    await queryRunner.dropTable('user_app_activity');
  }
}
