import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from './user.entity';

export type AgentEvalJudge = { dataSourceId: string; model: string };
export type AgentEvalToolSetting = { mode: 'stub' | 'real'; result?: unknown };

@Entity({ name: 'agent_eval_suites' })
export class AgentEvalSuite {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'organization_id', type: 'uuid' })
  organizationId: string;

  @Column({ name: 'name', type: 'varchar', length: 100 })
  name: string;

  @Column({ name: 'workflow_id', type: 'uuid' })
  workflowId: string;

  @Column({ name: 'agent_node_id', type: 'varchar', length: 255 })
  agentNodeId: string;

  @Column({ name: 'judge', type: 'jsonb', nullable: true })
  judge: AgentEvalJudge | null;

  @Column({ name: 'tools', type: 'jsonb', default: () => "'{}'::jsonb" })
  tools: Record<string, AgentEvalToolSetting>;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null;

  @Column({ name: 'updated_by', type: 'uuid', nullable: true })
  updatedBy: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'updated_by' })
  updatedByUser: User | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
