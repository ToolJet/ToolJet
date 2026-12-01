import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

export type AgentEvalRunStatus = 'queued' | 'running' | 'done' | 'cancelled' | 'failed';
export type AgentEvalVariant = {
  label: string;
  systemPrompt?: string;
  userPrompt?: string;
  model?: { dataSourceId: string; model: string };
};

@Entity({ name: 'agent_eval_runs' })
export class AgentEvalRun {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'suite_id', type: 'uuid' })
  suiteId: string;

  @Column({ name: 'organization_id', type: 'uuid' })
  organizationId: string;

  @Column({ name: 'status', type: 'varchar', length: 20 })
  status: AgentEvalRunStatus;

  @Column({ name: 'variants', type: 'jsonb' })
  variants: AgentEvalVariant[];

  @Column({ name: 'snapshot', type: 'jsonb' })
  snapshot: Record<string, unknown>;

  @Column({ name: 'totals', type: 'jsonb', nullable: true })
  totals: Record<string, unknown>[] | null;

  @Column({ name: 'done_count', type: 'int', default: 0 })
  doneCount: number;

  @Column({ name: 'total_count', type: 'int', default: 0 })
  totalCount: number;

  @Column({ name: 'error', type: 'text', nullable: true })
  error: string | null;

  @Column({ name: 'started_by', type: 'uuid', nullable: true })
  startedBy: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @Column({ name: 'finished_at', type: 'timestamp', nullable: true })
  finishedAt: Date | null;
}
