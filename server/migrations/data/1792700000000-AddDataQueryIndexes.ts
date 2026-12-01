import { QueryRunner } from 'typeorm';
import { DataMigration } from '../../src/migration-helpers/migration-mode';

const MIGRATION_NAME = 'AddDataQueryIndexes1792700000000';

// data_queries had only its primary key. Every app load reads queries by app version, and every Query Library
// "used by" / delete check finds consumers through the workspace's single static library data source.
// A data migration, built in beforeCommit(): CREATE INDEX takes SHARE on data_queries (reads keep working, writes wait),
// which the schema phase may not take on an existing table. CONCURRENTLY cannot run inside the migration transaction.
export class AddDataQueryIndexes1792700000000 implements DataMigration {
  public async up(): Promise<void> {
    console.log(`${MIGRATION_NAME}: [START] data_queries indexes: deferred to before commit`);
  }

  public async beforeCommit(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS "idx_data_queries_app_version_id" ON "data_queries" ("app_version_id")'
    );
    console.log(`${MIGRATION_NAME}: [PROGRESS] 1/2 (50%)`);
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS "idx_data_queries_data_source_id" ON "data_queries" ("data_source_id")'
    );
    console.log(`${MIGRATION_NAME}: [PROGRESS] 2/2 (100%)`);
    console.log(`${MIGRATION_NAME}: [SUCCESS] data_queries indexes finished.`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS "idx_data_queries_data_source_id"');
    await queryRunner.query('DROP INDEX IF EXISTS "idx_data_queries_app_version_id"');
  }
}
