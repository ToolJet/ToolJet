import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  BaseEntity,
  Unique,
  OneToMany,
} from 'typeorm';

export enum AppVersionStatus {
  DRAFT = 'DRAFT',
  PUBLISHED = 'PUBLISHED',
}
import { App } from './app.entity';
import { DataQuery } from './data_query.entity';
import { DataSource } from './data_source.entity';
import { Page } from './page.entity';
import { EventHandler } from './event_handler.entity';
import { WorkflowSchedule } from './workflow_schedule.entity';
import { User } from './user.entity';
import { WorkspaceBranch } from './workspace_branch.entity';

export enum AppVersionType {
  VERSION = 'version',
  BRANCH = 'branch',
}
@Entity({ name: 'app_versions' })
@Unique(['name', 'branchId'])
export class AppVersion extends BaseEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'co_relation_id', nullable: true })
  co_relation_id: string;

  @Column({ name: 'name' })
  name: string;

  @Column('simple-json', { name: 'definition' })
  definition;

  @Column('simple-json', { name: 'global_settings' })
  globalSettings;

  @Column('simple-json', { name: 'page_settings' })
  pageSettings;

  @Column({ name: 'show_viewer_navigation' })
  showViewerNavigation: boolean;

  @Column({ name: 'home_page_id' })
  homePageId: string;

  @Column({
    name: 'version_type',
    type: 'enum',
    enum: AppVersionType,
    default: AppVersionType.VERSION,
  })
  versionType: AppVersionType;

  @Column({ name: 'app_id' })
  appId: string;

  @Column({ name: 'current_environment_id' })
  currentEnvironmentId: string;

  @Column({ name: 'promoted_from' })
  promotedFrom: string;

  @Column({ name: 'parent_version_id', type: 'uuid', nullable: true })
  parentVersionId: string;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by' })
  user: User;

  // need to review if this should be a non-nullable field with default value as DRAFT status
  @Column({
    name: 'status',
    type: 'enum',
    enum: AppVersionStatus,
    enumName: 'version_status_enum',
    nullable: true,
  })
  status: AppVersionStatus;

  @Column({ name: 'description', type: 'varchar', length: 500, nullable: true })
  description: string;

  @Column({ name: 'published_at', type: 'timestamp', nullable: true })
  publishedAt: Date;

  @Column({ name: 'released_at', type: 'timestamp', nullable: true })
  releasedAt: Date;

  @Column({ name: 'is_stub', default: false })
  isStub: boolean;

  @Column({ name: 'branch_id', nullable: true })
  branchId: string;

  @ManyToOne(() => WorkspaceBranch, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'branch_id' })
  branch: WorkspaceBranch;

  @Column({ name: 'module_reference_id', type: 'uuid', nullable: true })
  moduleReferenceId: string;

  // Git-sync change token: git tree SHA of apps/<app>/ (or modules/<module>/) that
  // was last materialized into this version. Pull skips the app when the incoming
  // tree SHA matches this.
  @Column({ name: 'git_tree_sha', type: 'varchar', length: 64, nullable: true, default: null })
  gitTreeSha: string;

  // Content fingerprint of what this version last pushed to git. A review on a git branch only covers committed
  // content, so the draft must still match it.
  @Column({ name: 'committed_fingerprint', type: 'varchar', length: 80, nullable: true, default: null })
  committedFingerprint: string;

  @Column({ name: 'source_tag', type: 'varchar', length: 256, nullable: true })
  sourceTag: string;

  @Column({ name: 'slug', nullable: true })
  slug: string;

  @Column({ name: 'app_name', nullable: true })
  appName: string;

  @Column({ name: 'icon', nullable: true })
  icon: string;

  // One of APP_ICON_COLORS; NULL = never set (the dashboard falls back to its neutral colour).
  @Column({ name: 'icon_color', nullable: true })
  iconColor: string;

  @Column({ name: 'is_public', default: true, nullable: true })
  isPublic: boolean;

  // Branch-scoped webhook enablement for workflows. Fifth member of the branch-scoped
  // metadata set above; propagated across a branch's version rows by a DB trigger. NULL until
  // backfilled - readers fall back to apps.workflow_enabled.
  @Column({ name: 'workflow_enabled', nullable: true })
  workflowEnabled: boolean | null;

  // Static origin marker: the row originated from git sync (branch_id was set before backfill).
  // Also the canonical-row tiebreaker: synced rows sort first when resolving metadata.
  @Column({ name: 'is_synced', default: false })
  isSynced: boolean;

  // Git-sync dirty flag: flipped true by an edit (component/page/event/query/version-metadata)
  // made while isSynced is already true, i.e. content changed since the last push. Cleared back
  // to false on the next successful push. Content-blind by design — an edit followed by a revert
  // back to identical content still leaves this true until the next (no-op) push.
  @Column({ name: 'has_uncommitted_changes', default: false })
  hasUncommittedChanges: boolean;

  // The git commit this version's content matches: written by push, pull inside the app,
  // and the open-time pull at the workspace pull commit. Compared (by SHA and ancestry,
  // never by time) with the branch's workspace_pull_commit_sha to decide whether opening
  // the app must pull. Null = unknown (rows from before the column, or never synced).
  @Column({ name: 'synced_commit_sha', type: 'varchar', length: 40, nullable: true, default: null })
  syncedCommitSha: string | null;

  @Column({ name: 'synced_commit_message', type: 'text', nullable: true, default: null })
  syncedCommitMessage: string | null;

  // Display and audit only — never used to decide.
  @Column({ name: 'synced_at', type: 'timestamptz', nullable: true, default: null })
  syncedAt: Date | null;

  @CreateDateColumn({ default: () => 'now()', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ default: () => 'now()', name: 'updated_at' })
  updatedAt: Date;

  /**
   * Human-readable name for display purposes. For branch-type versions, the DB
   * `name` column stores a UUID (used as a unique key); this transient field
   * carries the actual branch name from WorkspaceBranch. For regular versions
   * it mirrors `name`. Not persisted — set at query time by service methods.
   */
  displayName?: string;

  @ManyToOne(() => App, (appVersion) => appVersion.id)
  @JoinColumn({ name: 'app_id' })
  app: App;

  @OneToMany(() => DataSource, (dataSource) => dataSource.appVersion)
  dataSources: DataSource[];

  @OneToMany(() => DataQuery, (dataQuery) => dataQuery.appVersion)
  dataQueries: DataQuery[];

  @OneToMany(() => Page, (page) => page.appVersion, { onDelete: 'CASCADE' })
  pages: Page[];

  @OneToMany(() => EventHandler, (eventHandler) => eventHandler.appVersion, {
    onDelete: 'CASCADE',
  })
  eventHandlers: EventHandler[];

  @OneToMany(() => WorkflowSchedule, (workflowSchedule) => workflowSchedule.workflow, {
    onDelete: 'CASCADE',
  })
  schedules: WorkflowSchedule[];

  isCurrentEditingVersion: boolean;
}
