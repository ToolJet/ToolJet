import { MigrationInterface, QueryRunner } from 'typeorm';

// Indexes for the keys that deleting a user or a workspace walks (ON DELETE SET NULL / CASCADE), so those deletes do not
// scan the comment tables. The tables are new in this release and still empty.
export class AddAppCommentIndexes1796620507003 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // migration-lint: allow-destructive indexes on tables created by CreateAppCommentThreads1796620507000
    await queryRunner.query('CREATE INDEX IF NOT EXISTS idx_app_comments_user_id ON app_comments (user_id)');
    // migration-lint: allow-destructive indexes on tables created by CreateAppCommentThreads1796620507000
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS idx_app_comment_threads_created_by ON app_comment_threads (created_by)'
    );
    // migration-lint: allow-destructive indexes on tables created by CreateAppCommentThreads1796620507000
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS idx_app_comment_threads_organization_id ON app_comment_threads (organization_id)'
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS idx_app_comment_threads_organization_id');
    await queryRunner.query('DROP INDEX IF EXISTS idx_app_comment_threads_created_by');
    await queryRunner.query('DROP INDEX IF EXISTS idx_app_comments_user_id');
  }
}
