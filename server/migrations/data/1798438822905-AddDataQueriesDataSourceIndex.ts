import { MigrationInterface, QueryRunner } from 'typeorm';

const MIGRATION_NAME = 'AddDataQueriesDataSourceIndex1798438822905';

/**
 * Deleting a data source looks up its queries, and the foreign key checks them again; without this
 * index both scan every workspace's queries.
 * Built in beforeCommit(): it blocks query writes, so the lock is taken last and held briefly.
 */
export class AddDataQueriesDataSourceIndex1798438822905 implements MigrationInterface {
  public async up(): Promise<void> {
    console.log(`${MIGRATION_NAME}: [START] Data queries data source index: deferred to before commit`);
  }

  public async beforeCommit(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS idx_data_queries_data_source_id ON data_queries (data_source_id)`
    );
    console.log(`${MIGRATION_NAME}: [SUCCESS] Data queries data source index finished.`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS idx_data_queries_data_source_id`);
  }
}
