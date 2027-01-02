import { MigrationInterface, QueryRunner } from 'typeorm';

const MIGRATION_NAME = 'AddDataSourcesOrganizationIndex1798020331399';

/**
 * Every data source list reads one workspace's rows; without this index it scans every workspace's.
 * Built in beforeCommit(): it blocks data source writes, so the lock is taken last and held briefly.
 */
export class AddDataSourcesOrganizationIndex1798020331399 implements MigrationInterface {
  public async up(): Promise<void> {
    console.log(`${MIGRATION_NAME}: [START] Data sources workspace index: deferred to before commit`);
  }

  public async beforeCommit(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS idx_data_sources_organization_id ON data_sources (organization_id)`
    );
    console.log(`${MIGRATION_NAME}: [SUCCESS] Data sources workspace index finished.`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS idx_data_sources_organization_id`);
  }
}
