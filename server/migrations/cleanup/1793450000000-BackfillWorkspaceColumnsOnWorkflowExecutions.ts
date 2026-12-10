import { MigrationInterface, QueryRunner } from 'typeorm';
import { withShortLock } from '../../src/migration-helpers/with-short-lock'; // migration-import-allowed: cleanup steps must go through the short-lock helper

const MIGRATION_NAME = 'BackfillWorkspaceColumnsOnWorkflowExecutions1793450000000';
const BATCH_SIZE = 5000;
const NO_ID = '00000000-0000-0000-0000-000000000000';

async function countLeft(queryRunner: QueryRunner): Promise<number> {
  const [{ count }] = await queryRunner.query(`SELECT COUNT(*) FROM workflow_executions WHERE organization_id IS NULL`);
  return parseInt(count, 10);
}

/** Returns the next ids to fill, in id order. The full run reads the primary key one time. */
async function nextBatch(queryRunner: QueryRunner, afterId: string): Promise<string[]> {
  const rows: { id: string }[] = await queryRunner.query(
    `SELECT id FROM workflow_executions WHERE organization_id IS NULL AND id > $1 ORDER BY id LIMIT $2`,
    [afterId, BATCH_SIZE]
  );
  return rows.map((row) => row.id);
}

/**
 * Fills the columns that AddWorkflowRunHistoryColumns1793500000100 adds, for runs created before them.
 * This is a cleanup: the run history reads a run without organization_id through its app version.
 * Each batch is one short transaction, so old pods do not wait on row locks.
 * A run whose app version is deleted stays empty. A rerun continues with the rows that are still empty.
 * Earlier releases ran this as a data migration. Where it ran, it does not run again.
 */
export class BackfillWorkspaceColumnsOnWorkflowExecutions1793450000000 implements MigrationInterface {
  transaction = false;
  // The first migration. Every database has it, so this cleanup is never held back.
  requires = 'MaybeCreateExtension1625814801415';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const total = await countLeft(queryRunner);
    console.log(`${MIGRATION_NAME}: [START] Backfilling workflow_executions: ${total}`);

    let lastId = NO_ID;
    let done = 0;
    for (let ids = await nextBatch(queryRunner, lastId); ids.length; ids = await nextBatch(queryRunner, lastId)) {
      lastId = ids[ids.length - 1];
      // Never SET updated_at: run durations use it. The ids come from the table, so inline SQL is safe.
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
    // Nothing to undo. The down() of the schema migration drops these columns.
  }
}
