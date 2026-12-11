import {
  BaseEntity,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { CustomTemplateDefinition } from './custom_template_definition.entity';

export enum CUSTOM_TEMPLATE_VISIBILITY {
  WORKSPACE = 'workspace',
  INSTANCE = 'instance',
}

@Entity({ name: 'custom_templates' })
export class CustomTemplate extends BaseEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 90 })
  name: string;

  @Column()
  handle: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'varchar', nullable: true })
  category: string | null;

  @Column({ type: 'varchar', default: CUSTOM_TEMPLATE_VISIBILITY.WORKSPACE })
  visibility: CUSTOM_TEMPLATE_VISIBILITY;

  @Column({ name: 'organization_id' })
  organizationId: string;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null;

  @Column({ name: 'updated_by', type: 'uuid', nullable: true })
  updatedBy: string | null;

  @Column({ name: 'source_app_id', type: 'uuid', nullable: true })
  sourceAppId: string | null;

  @Column({ name: 'source_version_id', type: 'uuid', nullable: true })
  sourceVersionId: string | null;

  @Column({ name: 'tooljet_version' })
  tooljetVersion: string;

  @Column({ type: 'jsonb', default: {} })
  metadata: Record<string, unknown>;

  @Column({ type: 'text', nullable: true })
  thumbnail: string | null;

  @CreateDateColumn({ default: () => 'now()', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ default: () => 'now()', name: 'updated_at' })
  updatedAt: Date;

  @OneToOne(() => CustomTemplateDefinition, (definition) => definition.template)
  @JoinColumn({ name: 'id', referencedColumnName: 'templateId' })
  definition?: CustomTemplateDefinition;
}
