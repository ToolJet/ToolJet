import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAgentEvals1796169600000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS agent_eval_suites (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        name varchar(100) NOT NULL,
        workflow_id uuid NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
        agent_node_id varchar(255) NOT NULL,
        judge jsonb,
        tools jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_by uuid REFERENCES users(id) ON DELETE SET NULL,
        updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now(),
        CONSTRAINT agent_eval_suites_organization_id_name_key UNIQUE (organization_id, name)
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS agent_eval_cases (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        suite_id uuid NOT NULL REFERENCES agent_eval_suites(id) ON DELETE CASCADE,
        name varchar(200) NOT NULL,
        input jsonb NOT NULL,
        expected jsonb NOT NULL,
        stubs jsonb,
        position integer NOT NULL,
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS agent_eval_runs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        suite_id uuid NOT NULL REFERENCES agent_eval_suites(id) ON DELETE CASCADE,
        organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        status varchar(20) NOT NULL,
        variants jsonb NOT NULL,
        snapshot jsonb NOT NULL,
        totals jsonb,
        done_count integer NOT NULL DEFAULT 0,
        total_count integer NOT NULL DEFAULT 0,
        error text,
        started_by uuid REFERENCES users(id) ON DELETE SET NULL,
        created_at timestamp NOT NULL DEFAULT now(),
        finished_at timestamp,
        CONSTRAINT agent_eval_runs_status_check CHECK (status IN ('queued', 'running', 'done', 'cancelled', 'failed'))
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS agent_eval_results (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        run_id uuid NOT NULL REFERENCES agent_eval_runs(id) ON DELETE CASCADE,
        case_id uuid REFERENCES agent_eval_cases(id) ON DELETE SET NULL,
        case_name varchar(200) NOT NULL,
        variant_index integer NOT NULL,
        status varchar(10) NOT NULL,
        output jsonb,
        fields jsonb NOT NULL DEFAULT '[]'::jsonb,
        score numeric(5,4),
        usage jsonb,
        steps jsonb,
        error text,
        duration_ms integer,
        created_at timestamp NOT NULL DEFAULT now(),
        CONSTRAINT agent_eval_results_run_case_variant_key UNIQUE (run_id, case_id, variant_index),
        CONSTRAINT agent_eval_results_status_check CHECK (status IN ('passed', 'failed', 'error'))
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS agent_eval_cases_suite_id_idx ON agent_eval_cases (suite_id, position)`
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS agent_eval_runs_suite_id_idx ON agent_eval_runs (suite_id, created_at)`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS agent_eval_results`);
    await queryRunner.query(`DROP TABLE IF EXISTS agent_eval_runs`);
    await queryRunner.query(`DROP TABLE IF EXISTS agent_eval_cases`);
    await queryRunner.query(`DROP TABLE IF EXISTS agent_eval_suites`);
  }
}
