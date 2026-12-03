import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity({ name: 'data_source_suggestions' })
export class DataSourceSuggestion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'suggestion_text' })
  suggestionText: string;

  @Column({ name: 'email' })
  email: string;

  @Column({ name: 'instance_id', type: 'uuid', nullable: true })
  instanceId: string | null;

  @Column({ name: 'organization_id', type: 'uuid', nullable: true })
  organizationId: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
