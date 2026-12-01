import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { AgentEvalToolSetting } from './agent_eval_suite.entity';

export type AgentEvalRule = 'exact' | 'number' | 'contains' | 'oneOf' | 'ignore' | 'judge';
export type AgentEvalExpectedField = {
  rule: AgentEvalRule;
  value?: unknown;
  tolerance?: number;
  values?: unknown[];
  rubric?: string;
};

@Entity({ name: 'agent_eval_cases' })
export class AgentEvalCase {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'suite_id', type: 'uuid' })
  suiteId: string;

  @Column({ name: 'name', type: 'varchar', length: 200 })
  name: string;

  @Column({ name: 'input', type: 'jsonb' })
  input: Record<string, unknown>;

  @Column({ name: 'expected', type: 'jsonb' })
  expected: Record<string, AgentEvalExpectedField>;

  @Column({ name: 'stubs', type: 'jsonb', nullable: true })
  stubs: Record<string, Pick<AgentEvalToolSetting, 'result'>> | null;

  @Column({ name: 'position', type: 'int' })
  position: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
