import { MigrationInterface, QueryRunner } from 'typeorm';

// App Builder comment threads and their comments. Threads belong to the app, not a version: a pin shows on every
// version where its anchor exists. Keys to existing tables (organizations, apps, users) are added in the data phase by
// AddAppCommentForeignKeys1796620507001: adding them here would stop writes to those tables while old pods serve.
export class CreateAppCommentThreads1796620507000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS app_comment_threads (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL,
        app_id uuid NOT NULL,
        page_co_relation_id uuid NULL,
        route varchar(2048) NULL,
        anchor_type varchar(16) NOT NULL CHECK (anchor_type IN ('component', 'code', 'canvas')),
        anchor_ref uuid NULL,
        anchors jsonb NULL,
        anchor_index integer NOT NULL DEFAULT 0 CHECK (anchor_index >= 0),
        offset_x double precision NOT NULL CHECK (offset_x BETWEEN 0 AND 100),
        offset_y double precision NOT NULL CHECK (offset_y BETWEEN 0 AND 100),
        status varchar(16) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
        created_by uuid NULL,
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS app_comments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        thread_id uuid NOT NULL REFERENCES app_comment_threads(id) ON DELETE CASCADE,
        user_id uuid NULL,
        body text NOT NULL,
        mentions uuid[] NOT NULL DEFAULT '{}',
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      )
    `);
    // migration-lint: allow-destructive indexes on the tables created above, which are empty
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS idx_app_comment_threads_app_id ON app_comment_threads (app_id)'
    );
    // migration-lint: allow-destructive indexes on the tables created above, which are empty
    await queryRunner.query('CREATE INDEX IF NOT EXISTS idx_app_comments_thread_id ON app_comments (thread_id)');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS app_comments');
    await queryRunner.query('DROP TABLE IF EXISTS app_comment_threads');
  }
}
