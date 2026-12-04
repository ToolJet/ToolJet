// migration-lint: allow-destructive the indexes are on agent_eval_runs and agent_eval_suites, tables of this unreleased feature (1796169600000-CreateAgentEvals)
import { MigrationInterface, QueryRunner } from 'typeorm';

export class AgentEvalRunGuards1796256000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE agent_eval_runs ADD COLUMN IF NOT EXISTS updated_at timestamp NOT NULL DEFAULT now()`
    );
    // One queued or running eval run per workspace
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS agent_eval_runs_one_active_per_org ON agent_eval_runs (organization_id) WHERE status IN ('queued', 'running')`
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS agent_eval_suites_workflow_id_idx ON agent_eval_suites (workflow_id)`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS agent_eval_suites_workflow_id_idx`);
    await queryRunner.query(`DROP INDEX IF EXISTS agent_eval_runs_one_active_per_org`);
    await queryRunner.query(`ALTER TABLE agent_eval_runs DROP COLUMN IF EXISTS updated_at`);
  }
}
