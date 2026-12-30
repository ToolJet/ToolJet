import {
  BaseEntity,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { InternalTable } from './internal_table.entity';
import { TooljetDbTablesGroupPermissions } from './tooljet_db_tables_group_permissions.entity';

// internal_tables.id: one logical table across environments.
@Entity({ name: 'group_tooljet_db_tables' })
export class GroupTooljetDbTables extends BaseEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'tooljet_db_tables_group_permissions_id' })
  tooljetDbTablesGroupPermissionsId: string;

  @Column({ name: 'internal_table_id' })
  tableId: string;

  @CreateDateColumn({ default: () => 'now()', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ default: () => 'now()', name: 'updated_at' })
  updatedAt: Date;

  @ManyToOne(() => TooljetDbTablesGroupPermissions, (permissions) => permissions.id)
  @JoinColumn({ name: 'tooljet_db_tables_group_permissions_id' })
  tooljetDbTablesGroupPermissions: TooljetDbTablesGroupPermissions;

  @ManyToOne(() => InternalTable, (table) => table.id)
  @JoinColumn({ name: 'internal_table_id' })
  table: InternalTable;
}
