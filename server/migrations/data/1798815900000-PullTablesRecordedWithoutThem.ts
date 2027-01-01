import { QueryRunner } from 'typeorm';
import { DataMigration } from '../../src/migration-helpers/migration-mode'; // migration-import-allowed: the data-migration contract

const MIGRATION_NAME = 'PullTablesRecordedWithoutThem1798815900000';

/**
 * Older versions record a commit as pulled and leave out its ToolJet Database tables, and the next pull is then skipped
 * as up to date. 'repull' equals no commit, so that pull runs once in full. Not null and not empty: both mean never
 * pulled, and make a branch copy the default branch's tables.
 */
export class PullTablesRecordedWithoutThem1798815900000 implements DataMigration {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const [{ total }]: { total: number }[] = await queryRunner.query(
      `SELECT COUNT(*)::int AS total FROM organization_git_sync_branches WHERE last_synced_commit <> ''`
    );
    console.log(`${MIGRATION_NAME}: [START] Marking pulled branches to be pulled again: ${total}`);
    if (!total) return;
    await queryRunner.query(
      `UPDATE organization_git_sync_branches SET last_synced_commit = 'repull' WHERE last_synced_commit <> ''`
    );
    console.log(`${MIGRATION_NAME}: [PROGRESS] ${total}/${total} (100%)`);
    console.log(`${MIGRATION_NAME}: [SUCCESS] Marking pulled branches to be pulled again finished.`);
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Not reversible: the recorded commits are gone, and the next pull records the right one.
  }
}
