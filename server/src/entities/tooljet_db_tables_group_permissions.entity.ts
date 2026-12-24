import {
  BaseEntity,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { GranularPermissions } from './granular_permissions.entity';
import { GroupTooljetDbTables } from './group_tooljet_db_tables.entity';

// Edit and Build with are one choice (Edit includes Build with); only the chosen one is stored true.
@Entity({ name: 'tooljet_db_tables_group_permissions' })
export class TooljetDbTablesGroupPermissions extends BaseEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ name: 'granular_permission_id' })
  granularPermissionId: string;

  @Column({ name: 'can_edit', nullable: false, default: false })
  canEdit: boolean;

  @Column({ name: 'can_use', nullable: false, default: false })
  canUse: boolean;

  @Column({ name: 'can_run_query', nullable: false, default: true })
  canRunQuery: boolean;

  @CreateDateColumn({ default: () => 'now()', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ default: () => 'now()', name: 'updated_at' })
  updatedAt: Date;

  @ManyToOne(() => GranularPermissions, (granularPermission) => granularPermission.id)
  @JoinColumn({ name: 'granular_permission_id' })
  granularPermissions: GranularPermissions;

  @OneToMany(() => GroupTooljetDbTables, (groupTable) => groupTable.tooljetDbTablesGroupPermissions, {
    onDelete: 'CASCADE',
  })
  groupTooljetDbTables: GroupTooljetDbTables[];
}
