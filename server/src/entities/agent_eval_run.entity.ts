import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { AgentEvalJudge, AgentEvalToolSetting } from './agent_eval_suite.entity';

export type AgentEvalRunStatus = 'queued' | 'running' | 'done' | 'cancelled' | 'failed';
export type AgentEvalVariant = {
  label: string;
  systemPrompt?: string;
  userPrompt?: string;
  model?: { dataSourceId: string; model: string };
};
/** What a run executes, fixed when it starts so later suite or workflow edits don't change it. */
export type AgentEvalRunSnapshot = {
  appVersionId: string;
  environmentId: string;
  nodeId: string;
  /** The Agent node's data on the workflow definition. */
  node: Record<string, unknown>;
  tools: Record<string, AgentEvalToolSetting>;
  judge: AgentEvalJudge | null;
};
/** One variant's totals over a finished run. */
export type AgentEvalVariantTotals = {
  cases: number;
  passed: number;
  failedRuns: number;
  fieldScore: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  judgeTokens: number;
  avgDurationMs: number;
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
  snapshot: AgentEvalRunSnapshot;

  @Column({ name: 'totals', type: 'jsonb', nullable: true })
  totals: AgentEvalVariantTotals[] | null;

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

  /** Touched on every saved result; a running run that stops updating is treated as stalled. */
  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @Column({ name: 'finished_at', type: 'timestamp', nullable: true })
  finishedAt: Date | null;
}
