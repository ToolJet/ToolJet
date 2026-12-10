import { MigrationInterface, QueryRunner } from 'typeorm';
import { createIndexConcurrently, withShortLock } from '../../src/migration-helpers/with-short-lock'; // migration-import-allowed: cleanup steps must go through the short-lock helpers
import { AddWorkflowRunHistoryKeysAndIndexes1793500000200 as AddKeys } from '../data/1793500000200-AddWorkflowRunHistoryKeysAndIndexes'; // migration-import-allowed: the keys this cleanup validates

// Postgres does not index the referencing side of a foreign key; without these, each cascaded delete of a run,
// workflow or app scans run history once per deleted row.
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
 * Finishes AddWorkflowRunHistoryKeysAndIndexes1793500000200 after writes reopen: builds the run-history indexes
 * CONCURRENTLY and validates its NOT VALID keys (SHARE UPDATE EXCLUSIVE). Both scan workflow_executions, so they take
 * longer on a big table but never pause its writers. Runs after BackfillWorkspaceColumnsOnWorkflowExecutions1793450000000,
 * so the org indexes are built once over filled rows. Nothing released reads what this adds, so it runs on the
 * upgrade that ships it.
 */
export class ValidateWorkflowRunHistoryKeys1796897824386 implements MigrationInterface {
  transaction = false;
  // Adds only, so nothing waits: the first migration, which every database being upgraded has recorded.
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
    // The keys stay validated: AddWorkflowRunHistoryKeysAndIndexes1793500000200's down() drops them.
    for (const [name] of [...INDEXES].reverse()) await queryRunner.query(`DROP INDEX IF EXISTS ${name}`);
  }
}
