import { MigrationInterface, QueryRunner } from 'typeorm';

// One run of a Code mode app version's tests, kept for the Tests panel, the chat result and the publish gate. A run
// belongs to the source as it was (revision and content hash), so a later edit makes it out of date rather than wrong.
export class CreateAppTestRuns1795769463380 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS app_test_runs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        app_id uuid NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
        app_version_id uuid NOT NULL REFERENCES app_versions(id) ON DELETE CASCADE,
        source_revision integer,
        source_content_hash varchar(64),
        trigger varchar(16) NOT NULL,
        status varchar(24) NOT NULL,
        results jsonb NOT NULL DEFAULT '{}'::jsonb,
        duration_ms integer,
        created_by uuid,
        created_at timestamp NOT NULL DEFAULT now()
      )
    `);
    // migration-lint: allow-destructive index on the table created above
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS idx_app_test_runs_version_created ON app_test_runs (app_version_id, created_at DESC)'
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS app_test_runs');
  }
}
