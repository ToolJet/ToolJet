import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

export type AgentEvalResultStatus = 'passed' | 'failed' | 'error';
export type AgentEvalFieldScore = {
  path: string;
  rule: string;
  expected?: unknown;
  actual?: unknown;
  pass: boolean | null;
  reason?: string;
};

@Entity({ name: 'agent_eval_results' })
export class AgentEvalResult {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'run_id', type: 'uuid' })
  runId: string;

  @Column({ name: 'case_id', type: 'uuid', nullable: true })
  caseId: string | null;

  @Column({ name: 'case_name', type: 'varchar', length: 200 })
  caseName: string;

  @Column({ name: 'variant_index', type: 'int' })
  variantIndex: number;

  @Column({ name: 'status', type: 'varchar', length: 10 })
  status: AgentEvalResultStatus;

  @Column({ name: 'output', type: 'jsonb', nullable: true })
  output: unknown;

  @Column({ name: 'fields', type: 'jsonb', default: () => "'[]'::jsonb" })
  fields: AgentEvalFieldScore[];

  @Column({ name: 'score', type: 'numeric', precision: 5, scale: 4, nullable: true })
  score: string | null;

  @Column({ name: 'usage', type: 'jsonb', nullable: true })
  usage: Record<string, unknown> | null;

  @Column({ name: 'steps', type: 'jsonb', nullable: true })
  steps: unknown[] | null;

  @Column({ name: 'error', type: 'text', nullable: true })
  error: string | null;

  @Column({ name: 'duration_ms', type: 'int', nullable: true })
  durationMs: number | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
