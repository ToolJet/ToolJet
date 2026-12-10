import { MigrationInterface, QueryRunner } from 'typeorm';
import { withShortLock } from '../../src/migration-helpers/with-short-lock'; // migration-import-allowed: cleanup steps must go through the short-lock helper

const MIGRATION_NAME = 'BackfillWorkspaceColumnsOnWorkflowExecutions1793450000000';
const BATCH_SIZE = 5000;
const NO_ID = '00000000-0000-0000-0000-000000000000';

async function countLeft(queryRunner: QueryRunner): Promise<number> {
  const [{ count }] = await queryRunner.query(`SELECT COUNT(*) FROM workflow_executions WHERE organization_id IS NULL`);
  return parseInt(count, 10);
}

/** Next ids still to fill, in id order: one pass over the primary key in total, however many rows are left. */
async function nextBatch(queryRunner: QueryRunner, afterId: string): Promise<string[]> {
  const rows: { id: string }[] = await queryRunner.query(
    `SELECT id FROM workflow_executions WHERE organization_id IS NULL AND id > $1 ORDER BY id LIMIT $2`,
    [afterId, BATCH_SIZE]
  );
  return rows.map((row) => row.id);
}

/**
 * Fills the columns AddWorkflowRunHistoryColumns1793500000100 adds, for runs created before them. A cleanup, not a
 * data migration: the run history reads a row with no organization_id through its app version
 * (workflow-execution.repository.ts), so nothing waits on it, and each batch is its own short transaction, so old
 * pods updating a running run never wait on a row lock held to the end of the data phase. Rows whose app version is
 * gone stay empty. Only rows with no organization_id are touched, so a rerun resumes where it stopped.
 * Earlier releases ran this as a data migration; where it ran, this does not run again.
 */
export class BackfillWorkspaceColumnsOnWorkflowExecutions1793450000000 implements MigrationInterface {
  transaction = false;
  // Adds only, so nothing waits: the first migration, which every database being upgraded has recorded.
  requires = 'MaybeCreateExtension1625814801415';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const total = await countLeft(queryRunner);
    console.log(`${MIGRATION_NAME}: [START] Backfilling workflow_executions: ${total}`);

    let lastId = NO_ID;
    let done = 0;
    for (let ids = await nextBatch(queryRunner, lastId); ids.length; ids = await nextBatch(queryRunner, lastId)) {
      lastId = ids[ids.length - 1];
      // Never SET updated_at: historical durations derive from it. Ids come from the table, so inlining them is safe.
      await withShortLock(queryRunner, [
        `UPDATE workflow_executions e
         SET organization_id = a.organization_id,
             app_id          = a.id,
             trigger_type    = CASE WHEN e.schedule_id IS NOT NULL THEN 'schedule' ELSE 'unknown' END,
             started_at      = e.created_at,
             finished_at     = CASE WHEN e.executed THEN e.updated_at ELSE NULL END
         FROM app_versions av
         JOIN apps a ON a.id = av.app_id
         WHERE av.id = e.app_version_id
           AND e.organization_id IS NULL
           AND e.id = ANY('{${ids.join(',')}}'::uuid[])`,
      ]);
      done += ids.length;
      console.log(
        `${MIGRATION_NAME}: [PROGRESS] ${done}/${total} (${total ? ((done / total) * 100).toFixed(1) : '100.0'}%)`
      );
    }
    console.log(`${MIGRATION_NAME}: [SUCCESS] Backfill finished.`);
  }

  public async down(): Promise<void> {
    // Nothing to undo: the schema migration's down() drops the backfilled columns.
  }
}
