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
} from 'typeorm';
import { Organization } from './organization.entity';

// Why ToolJet's approval status could not be posted: the git provider refused ToolJet's access, or anything else.
export type ReviewStatusError = 'permission' | 'failed';

@Entity({ name: 'organization_git_sync_branches' })
@Unique(['organizationId', 'name'])
export class WorkspaceBranch extends BaseEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'organization_id' })
  organizationId: string;

  @Column({ name: 'branch_name' })
  name: string;

  @Column({ name: 'is_default', default: false })
  isDefault: boolean;

  @Column({ name: 'source_branch_id', nullable: true })
  sourceBranchId: string;

  @Column({ name: 'created_by', nullable: true, default: null })
  createdBy: string;

  // Git-sync change tokens (git-native). last_synced_commit is the branch HEAD we
  // last pulled — equal to the remote HEAD ⇒ skip the whole pull without cloning.
  // The *_git_tree_sha columns are the tree SHAs of apps/, modules/, workflows/, data-sources/
  // — equal ⇒ skip that whole category. Written only after the matching level
  // imports with zero errors, so a failure leaves the old value and forces a retry.
  @Column({ name: 'last_synced_commit', type: 'varchar', length: 64, nullable: true, default: null })
  lastSyncedCommit: string;

  @Column({ name: 'apps_git_tree_sha', type: 'varchar', length: 64, nullable: true, default: null })
  appsGitTreeSha: string;

  @Column({ name: 'modules_git_tree_sha', type: 'varchar', length: 64, nullable: true, default: null })
  modulesGitTreeSha: string;

  @Column({ name: 'data_sources_git_tree_sha', type: 'varchar', length: 64, nullable: true, default: null })
  dataSourcesGitTreeSha: string;

  @Column({ name: 'workflows_git_tree_sha', type: 'varchar', length: 64, nullable: true, default: null })
  workflowsGitTreeSha: string;

  @Column({ name: 'tooljet_db_git_tree_sha', type: 'varchar', length: 64, nullable: true, default: null })
  tooljetDbGitTreeSha: string;

  // Whether ToolJet could last post its approval status on the branch's pull request; null when it went through.
  @Column({ name: 'review_status_error', type: 'varchar', length: 20, nullable: true, default: null })
  reviewStatusError: ReviewStatusError | null;

  // The commit the last workspace pull cloned (X). Opening an app, module or workflow loads
  // this commit, not the branch HEAD. Separate from last_synced_commit, which a single-app
  // push also moves. Message and time are for display only.
  @Column({ name: 'workspace_pull_commit_sha', type: 'varchar', length: 40, nullable: true, default: null })
  workspacePullCommitSha: string | null;

  @Column({ name: 'workspace_pull_commit_message', type: 'text', nullable: true, default: null })
  workspacePullCommitMessage: string | null;

  @Column({ name: 'workspace_pull_at', type: 'timestamptz', nullable: true, default: null })
  workspacePullAt: Date | null;

  @CreateDateColumn({ default: () => 'now()', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ default: () => 'now()', name: 'updated_at' })
  updatedAt: Date;

  @ManyToOne(() => Organization, (org) => org.id, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id' })
  organization: Organization;

  @ManyToOne(() => WorkspaceBranch, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'source_branch_id' })
  sourceBranch: WorkspaceBranch;
}
