import { MigrationInterface, QueryRunner } from 'typeorm';
import { withShortLock } from '../../src/migration-helpers/with-short-lock'; // migration-import-allowed: cleanup steps must go through the short-lock helper

/**
 * Drops the tables of the removed canvas comments feature (x/y pins per app version), replaced by
 * app_comment_threads / app_comments.
 */
export class DropLegacyCommentTables1796620507002 implements MigrationInterface {
  transaction = false;
  // A migration of v4.0.10-lts, which no longer reads or writes these tables.
  requires = 'AllowBitbucketInGitSyncWebhookEventsCheck1795675998001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Children first: comment_users references comments, which references threads.
    await withShortLock(queryRunner, ['DROP TABLE IF EXISTS comment_users']);
    await withShortLock(queryRunner, ['DROP TABLE IF EXISTS comments']);
    await withShortLock(queryRunner, ['DROP TABLE IF EXISTS threads']);
  }

  public async down(): Promise<void> {
    // Not restored: the removed feature's data has no reader in any release that can still be rolled back to.
  }
}
