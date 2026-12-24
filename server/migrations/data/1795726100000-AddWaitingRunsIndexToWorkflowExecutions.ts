import { QueryRunner } from 'typeorm';
import { DataMigration } from '../../src/migration-helpers/migration-mode';

const MIGRATION_NAME = 'AddWaitingRunsIndexToWorkflowExecutions1795726100000';

// Partial so it stays small; built in beforeCommit(): it locks workflow_executions, which old pods still write.
export class AddWaitingRunsIndexToWorkflowExecutions1795726100000 implements DataMigration {
  public async up(): Promise<void> {
    console.log(`${MIGRATION_NAME}: [START] Waiting runs index: deferred to before commit`);
  }

  public async beforeCommit(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS idx_workflow_executions_org_waiting
         ON workflow_executions (organization_id)
         WHERE status IN ('waiting', 'waiting_for_delay')`
    );
    console.log(`${MIGRATION_NAME}: [PROGRESS] 1/1 (100%)`);
    console.log(`${MIGRATION_NAME}: [SUCCESS] Waiting runs index finished.`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS idx_workflow_executions_org_waiting');
  }
}
