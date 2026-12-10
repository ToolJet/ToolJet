import { MigrationInterface, QueryRunner } from 'typeorm';

const MIGRATION_NAME = 'AddWorkflowRunHistoryKeysAndIndexes1793500000200';

type ForeignKey = { table: string; column: string; references: string; onDelete: 'CASCADE' | 'SET NULL' };

/**
 * Finishes CreateWorkflowApprovalRequests1793500000000 and AddWorkflowRunHistoryColumns1793500000100: fills schedules'
 * app_id, then adds the foreign keys NOT VALID and the schedule name index. Runs in beforeCommit(): adding a key
 * locks both tables against writes (sign-in writes users, old pods write runs) until commit, so it goes last and does
 * no work that grows with workflow_executions. The cleanup ValidateWorkflowRunHistoryKeys1796897824386 validates the
 * keys and builds the run-history indexes after writes reopen, without blocking them.
 * Safe to run again: keys are skipped when the column already has one, the index uses IF NOT EXISTS.
 */
export class AddWorkflowRunHistoryKeysAndIndexes1793500000200 implements MigrationInterface {
  /** Static, not exported: a migration file exports only its class. The cleanup validates these. */
  static readonly FOREIGN_KEYS: readonly ForeignKey[] = [
    { table: 'workflow_approval_requests', column: 'workflow_execution_id', references: 'workflow_executions', onDelete: 'CASCADE' },
    { table: 'workflow_approval_requests', column: 'execution_node_id', references: 'workflow_execution_nodes', onDelete: 'CASCADE' },
    { table: 'workflow_approval_requests', column: 'resolved_by_user_id', references: 'users', onDelete: 'SET NULL' },
    { table: 'workflow_approval_requests', column: 'organization_id', references: 'organizations', onDelete: 'CASCADE' },
    { table: 'workflow_approval_requests', column: 'app_id', references: 'apps', onDelete: 'CASCADE' },
    { table: 'workflow_executions', column: 'parent_execution_id', references: 'workflow_executions', onDelete: 'CASCADE' },
    { table: 'workflow_executions', column: 'parent_node_id', references: 'workflow_execution_nodes', onDelete: 'SET NULL' },
    { table: 'workflow_executions', column: 'schedule_id', references: 'workflow_schedules', onDelete: 'SET NULL' },
    { table: 'workflow_executions', column: 'organization_id', references: 'organizations', onDelete: 'CASCADE' },
    { table: 'workflow_executions', column: 'app_id', references: 'apps', onDelete: 'CASCADE' },
    { table: 'workflow_executions', column: 'trigger_source_app_id', references: 'apps', onDelete: 'SET NULL' },
    { table: 'workflow_schedules', column: 'app_id', references: 'apps', onDelete: 'CASCADE' },
  ];

  public async up(): Promise<void> {
    console.log(`${MIGRATION_NAME}: [START] Workflow run history keys: deferred to before commit`);
  }

  public async beforeCommit(queryRunner: QueryRunner): Promise<void> {
    const foreignKeys = AddWorkflowRunHistoryKeysAndIndexes1793500000200.FOREIGN_KEYS;
    const total = foreignKeys.length + 2;
    let done = 0;
    const progress = () => {
      done += 1;
      console.log(`${MIGRATION_NAME}: [PROGRESS] ${done}/${total} (${Math.round((done / total) * 100)}%)`);
    };

    await queryRunner.query(`
      UPDATE workflow_schedules schedule
      SET app_id = version.app_id
      FROM app_versions version
      WHERE version.id = schedule.workflow_id AND schedule.app_id IS NULL
    `);
    progress();

    for (const { table, column, references, onDelete } of foreignKeys) {
      const [{ exists }] = await queryRunner.query(
        `SELECT EXISTS (
           SELECT 1 FROM pg_constraint c
           JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
           WHERE c.contype = 'f' AND c.conrelid = $1::regclass AND a.attname = $2
         ) AS "exists"`,
        [table, column]
      );
      if (!exists) {
        // NOT VALID: checks new rows only, so existing rows are not scanned while writes are locked.
        await queryRunner.query(
          `ALTER TABLE ${table} ADD CONSTRAINT fk_${table}_${column} FOREIGN KEY (${column}) REFERENCES ${references} (id) ON DELETE ${onDelete} NOT VALID`
        );
      }
      progress();
    }

    // Schedule names are unique per workflow, case and outer spaces ignored. workflow_schedules stays small.
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_workflow_schedules_app_name
      ON workflow_schedules (app_id, LOWER(BTRIM(name)))
      WHERE name IS NOT NULL
    `);
    progress();
    console.log(`${MIGRATION_NAME}: [SUCCESS] Workflow run history keys finished.`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS uq_workflow_schedules_app_name`);
    for (const { table, column } of [...AddWorkflowRunHistoryKeysAndIndexes1793500000200.FOREIGN_KEYS].reverse()) {
      await queryRunner.query(`ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS fk_${table}_${column}`);
    }
  }
}
