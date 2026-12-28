import { Entity, Column, PrimaryColumn, CreateDateColumn, BaseEntity, ManyToOne, JoinColumn } from 'typeorm';
import { InternalTable } from './internal_table.entity';

@Entity({ name: 'internal_table_relations' })
export class InternalTableRelation extends BaseEntity {
  // Not generated: every writer sets this explicitly. This is the physical Postgres table name,
  // and it is an identity of its own — independent of internalTableId. Never assume a relation
  // between the two: rows written by the relation backfill migration have them equal, while
  // create_table mints a fresh uuid, so nothing created since has them equal. Both shapes coexist
  // permanently. Resolve a physical name through TooljetDbRelationResolverService; never use a
  // logical internal_tables id as a table name.
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ name: 'internal_table_id' })
  internalTableId: string;

  @Column({ name: 'environment_id' })
  environmentId: string;

  @Column({ name: 'branch_id' })
  branchId: string;

  // Never written by entity saves: a stale entity would overwrite a reset. Raw SQL only (recorder, push).
  @Column({ name: 'is_synced', type: 'boolean', default: false, insert: false, update: false })
  isSynced: boolean;

  // Set only while this environment lags a rename made in development. NULL = internal_tables.table_name.
  // Raw SQL only: a stale entity save during a promote would overwrite a rename's pin.
  @Column({ name: 'table_name', type: 'varchar', nullable: true, insert: false, update: false })
  tableName: string | null;

  // { columns: { column_names: { [name]: uuid }, configurations: { [uuid]: cfg } } }
  @Column({ type: 'jsonb', name: 'configurations', nullable: true })
  configurations: any;

  // Set by the rollout migration when a table could not be baselined. NULL = baselined fine.
  @Column({ name: 'baseline_error', type: 'text', nullable: true })
  baselineError: string | null;

  // Set when the table is dropped on this branch. Raw SQL only, for the same reason as tableName.
  @Column({ name: 'dropped_at', type: 'timestamptz', nullable: true, insert: false, update: false })
  droppedAt: Date | null;

  // Set by a pull that finished a history ending in the drop; false means git may still have the table. Raw SQL only.
  @Column({ name: 'dropped_in_git', type: 'boolean', default: false, insert: false, update: false })
  droppedInGit: boolean;

  // A pull or an attach added the table and its history has not run to the end yet. A pull's table is also
  // is_synced; only an attach resumes one that isn't. Raw SQL only.
  @Column({ name: 'pull_unfinished', type: 'boolean', default: false, insert: false, update: false })
  pullUnfinished: boolean;

  @CreateDateColumn({ default: () => 'now()', name: 'created_at' })
  createdAt: Date;

  @ManyToOne(() => InternalTable, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'internal_table_id' })
  internalTable: InternalTable;
}
