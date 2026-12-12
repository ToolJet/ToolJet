import { MigrationInterface, QueryRunner } from 'typeorm';
import { createIndexConcurrently, withShortLock } from '../../src/migration-helpers/with-short-lock'; // migration-import-allowed: cleanup steps must go through the short-lock helpers
import { AddWorkflowRunHistoryKeysAndIndexes1793500000200 as AddKeys } from '../data/1793500000200-AddWorkflowRunHistoryKeysAndIndexes'; // migration-import-allowed: the keys this cleanup validates

// Postgres does not index the referencing column of a foreign key.
// Without these indexes, each cascaded delete of a run, workflow or app scans the run history.
const INDEXES: readonly [name: string, definition: string][] = [
  ['idx_workflow_executions_parent_execution_id', 'ON workflow_executions (parent_execution_id)'],
  ['idx_workflow_executions_parent_node_id', 'ON workflow_executions (parent_node_id)'],
  ['idx_workflow_executions_schedule_id', 'ON workflow_executions (schedule_id)'],
  ['idx_workflow_executions_trigger_source_app_id', 'ON workflow_executions (trigger_source_app_id)'],
  // WHERE organization_id = $1 [AND app_id = $2] ORDER BY created_at DESC LIMIT n
  ['idx_workflow_executions_org_created', 'ON workflow_executions (organization_id, created_at DESC)'],
  ['idx_workflow_executions_org_app_created', 'ON workflow_executions (organization_id, app_id, created_at DESC)'],
];

/**
 * Completes AddWorkflowRunHistoryKeysAndIndexes1793500000200 after writes open again.
 * Builds the run-history indexes CONCURRENTLY and validates the NOT VALID keys.
 * Both steps scan workflow_executions, but writers do not wait.
 * Runs after BackfillWorkspaceColumnsOnWorkflowExecutions1793450000000, so the backfill does not update these indexes.
 */
export class ValidateWorkflowRunHistoryKeys1796897824386 implements MigrationInterface {
  transaction = false;
  // The first migration. Every database has it, so this cleanup is never held back.
  requires = 'MaybeCreateExtension1625814801415';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [name, definition] of INDEXES) await createIndexConcurrently(queryRunner, name, definition);
    for (const { table, column } of AddKeys.FOREIGN_KEYS) {
      const key = `fk_${table}_${column}`;
      await withShortLock(queryRunner, [
        `DO $$ BEGIN
           IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = '${key}' AND conrelid = '${table}'::regclass AND NOT convalidated) THEN
             ALTER TABLE ${table} VALIDATE CONSTRAINT ${key};
           END IF;
         END $$`,
      ]);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // The keys stay. The down() of AddWorkflowRunHistoryKeysAndIndexes1793500000200 drops them.
    for (const [name] of [...INDEXES].reverse()) await queryRunner.query(`DROP INDEX IF EXISTS ${name}`);
  }
}
