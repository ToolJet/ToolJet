import { MigrationInterface, QueryRunner } from 'typeorm';

// Pending and approved password confirmations for admin and credential actions (src/modules/action-confirmations),
// and the short confirmed window (grant) a used one can open. Rows live minutes; the server deletes expired ones. No keys to users or sessions: a confirmation whose user or
// session is gone can never be used, and keys to those tables would lock them while old pods serve.
export class CreateActionConfirmations1796724588751 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS action_confirmations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        session_id uuid NOT NULL,
        organization_id uuid NULL,
        request_hash varchar(64) NOT NULL,
        summary jsonb NOT NULL,
        page_key_hash varchar(64) NULL,
        failed_attempts integer NOT NULL DEFAULT 0,
        approved_at timestamp NULL,
        used_at timestamp NULL,
        grant_hash varchar(64) NULL,
        grant_expires_at timestamp NULL,
        expires_at timestamp NOT NULL,
        created_at timestamp NOT NULL DEFAULT now()
      )
    `);
    // migration-lint: allow-destructive index on the table this migration creates
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS action_confirmations_expires_at_idx ON action_confirmations (expires_at)'
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS action_confirmations');
  }
}
