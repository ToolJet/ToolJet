import { ReviewStatusError, WorkspaceBranch } from '@entities/workspace_branch.entity';
import { User } from '@entities/user.entity';
import { CreateBranchDto, WorkspacePushDto, PullConflictResolutionDto } from '../dto';
import { PullDiagnostics } from '../types';
import { GitSyncSource, GitSyncTrigger } from '@modules/git-sync-audit/types';

export interface WorkspaceBranchListResponse {
  branches: WorkspaceBranch[];
  activeBranchId: string | null;
  // Whether the workspace supports multiple branches. When false (single-branch mode) only the
  // default branch is returned and the UI disables branch create / switch.
  isMultiBranchingEnabled?: boolean;
}

// A branch's pull request into the default branch, as the git provider reports it.
export interface BranchPullRequest {
  number: number;
  url: string;
  title: string;
  status: 'open' | 'merged' | 'closed';
  mergedAt: string | null;
}

// Where a git branch stands for its pull request: each app draft's review, and whether every committed app is
// approved (`ready`). `pullRequest` is null when there is none, or when the provider could not be asked
// (`pullRequestError`).
export interface BranchReviewStatusResponse {
  branchName: string;
  defaultBranchName: string | null;
  isDefault: boolean;
  pullRequest: BranchPullRequest | null;
  pullRequestError: string | null;
  apps: Array<{
    appId: string;
    versionId: string;
    name: string;
    reviewId: string | null;
    status: string;
    mergedWithoutApproval: boolean;
  }>;
  ready: boolean;
  // ToolJet's comment and status on the branch's pull request (GitHub, GitLab); null where none is kept. `commit` is
  // the commit its verdict is for, null while no pull request is open.
  reviewComment: BranchReviewComment | null;
}

export interface BranchReviewComment {
  state: 'approved' | 'pending' | 'changes_requested';
  commit: string | null;
  // Why ToolJet's last status on the pull request was refused; null when it went through.
  statusError: ReviewStatusError | null;
}

export interface CheckUpdatesResponse {
  hasUpdates: boolean;
  latestCommit: {
    message: string;
    author: string;
    date: string;
    sha: string;
  } | null;
}

// Whether anything on the branch has content not yet in git: an app, module or workflow draft edited
// since its last push or (feature branches) never pushed, or a data source edited since its last push.
// `resources` lists what is edited since its last push — the same list a pull is blocked on. It can
// be empty while hasUncommittedChanges is true: never-pushed feature-branch drafts are not in it.
export interface BranchUncommittedStatus {
  hasUncommittedChanges: boolean;
  resources: { type: string; id: string; name: string; slug?: string }[];
  // The branch's workspace pull commit (X), named by the dashboard git tag. Returned here so the
  // header refreshes it with the status on every page and after a push or pull. Null until the
  // branch has been pulled (or created) since the upgrade that added it.
  workspacePullCommit: { sha: string; message: string | null; at: Date | null } | null;
}

// upToDate: the remote branch HEAD hasn't moved since the last full pull, so the pull was skipped
export interface PullWorkspaceResponse {
  success: boolean;
  upToDate?: boolean;
  diagnostics?: PullDiagnostics;
}

export interface PullWorkspaceOptions {
  source?: 'auto-sync';
  audit?: { trigger: GitSyncTrigger; source?: Partial<GitSyncSource> };
  /** Git's drop lines the user agreed to. */
  approvedTableDrops?: string[];
}

export interface IWorkspaceBranchService {
  list(organizationId: string, userId?: string): Promise<WorkspaceBranchListResponse>;
  createBranch(
    organizationId: string,
    dto: CreateBranchDto,
    user?: User
  ): Promise<{ enqueued: boolean; isImport: boolean }>;
  switchBranch(
    organizationId: string,
    branchId: string,
    appId?: string,
    userId?: string
  ): Promise<{ success: boolean; resolvedAppId?: string }>;
  // Heavy delete (remote ref + DB cascade) runs on the git-sync queue — the request only enqueues
  deleteWorkspaceBranch(organizationId: string, branchId: string, user?: User): Promise<{ enqueued: boolean }>;
  pushWorkspace(organizationId: string, dto: WorkspacePushDto, user?: User): Promise<{ success: boolean }>;
  pullWorkspace(
    organizationId: string,
    user?: User,
    sourceBranch?: string,
    branchId?: string,
    options?: PullWorkspaceOptions
  ): Promise<PullWorkspaceResponse>;
  resolveConflicts(
    organizationId: string,
    resolutions: PullConflictResolutionDto[],
    branchId?: string
  ): Promise<{ success: boolean }>;
  pullApp(
    organizationId: string,
    user: User,
    appId: string,
    branchId?: string,
    tagSha?: string,
    tagName?: string,
    tagDescription?: string
  ): Promise<{ success: boolean; draftVersionId: string | null }>;
  ensureAppDraft(
    organizationId: string,
    appId: string,
    branchId: string | undefined,
    user: User,
    tagSha?: string,
    tagName?: string
  ): Promise<{ draftVersionId: string | null }>;
  pullModule(
    organizationId: string,
    user: User,
    moduleId: string,
    branchId?: string,
    tagSha?: string,
    tagName?: string,
    tagDescription?: string
  ): Promise<{ success: boolean; draftVersionId: string | null }>;
  checkForUpdates(organizationId: string, branch?: string): Promise<CheckUpdatesResponse>;
  listRemoteBranches(organizationId: string): Promise<{ branches: any[] }>;
  getPullRequests(organizationId: string): Promise<any>;
  getBranchReviewStatus(organizationId: string, branchId: string): Promise<BranchReviewStatusResponse>;
  retryReviewStatus(organizationId: string, branchId: string): Promise<void>;
  getEntityTags(organizationId: string, coRelationId: string): Promise<any[]>;
  getUncommittedStatus(organizationId: string, branchId: string): Promise<BranchUncommittedStatus>;
}
