import { BaseEntity, Column, Entity, OneToOne, PrimaryColumn } from 'typeorm';
import { CustomTemplate } from './custom_template.entity';

/** The export bundle of a custom template, kept apart so listing templates never loads it. */
@Entity({ name: 'custom_template_definitions' })
export class CustomTemplateDefinition extends BaseEntity {
  @PrimaryColumn({ name: 'template_id', type: 'uuid' })
  templateId: string;

  @Column({ type: 'jsonb' })
  definition: Record<string, unknown>;

  @OneToOne(() => CustomTemplate, (template) => template.definition)
  template?: CustomTemplate;
}
