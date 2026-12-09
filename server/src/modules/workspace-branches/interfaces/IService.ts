import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { User } from '@entities/user.entity';
import { CreateBranchDto, WorkspacePushDto, PullConflictResolutionDto } from '../dto';
import { PullDiagnostics } from '../types';

export interface WorkspaceBranchListResponse {
  branches: WorkspaceBranch[];
  activeBranchId: string | null;
  // Whether the workspace supports multiple branches. When false (single-branch mode) only the
  // default branch is returned and the UI disables branch create / switch.
  isMultiBranchingEnabled?: boolean;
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
    branchId?: string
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
  getEntityTags(organizationId: string, coRelationId: string): Promise<any[]>;
  getUncommittedStatus(organizationId: string, branchId: string): Promise<BranchUncommittedStatus>;
}
