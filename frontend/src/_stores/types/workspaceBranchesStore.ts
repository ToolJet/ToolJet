import type { TablesBehind } from '@/_services/gitTablesReport';

interface IOrgGitConfig {
  id: string;
  git_type: string;
  gitType?: string;
  repoUrl?: string;
  defaultGitBranch?: string;
  repo_url: string;
  default_git_branch: string;
  is_branching_enabled: boolean;
  is_git_sync_configured: boolean;
}

interface ICurrentBranch {
  id: string;
  organizationId: string;
  name: string;
  isDefault: boolean;
  is_default?: boolean;
  sourceBranchId: string | null;
  createdBy: string;
  lastSyncedCommit: string;
  appsGitTreeSha: string | null;
  modulesGitTreeSha: string | null;
  dataSourcesGitTreeSha: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ITableDrop {
  dropId: string;
  tableId: string;
  name: string;
  usedBy: Array<{ id: string; name: string; type: string }>;
  /** Environments above development that keep the table. */
  keptIn: string[];
}

export interface ITableDropRequest {
  drops: ITableDrop[];
  answer: (confirmed: boolean) => void;
}

export interface ITablesBehindRequest extends TablesBehind {
  answer: (confirmed: boolean) => void;
}

// Server responses of the git calls are not typed yet, hence `unknown`; narrow at the call site.
interface IPushOptions {
  deletionOnly?: boolean;
  onlyUnsyncedDatasources?: boolean;
}

export interface IMissingTable {
  id: string;
  name: string | null;
  reason: 'in_git' | 'left_out' | 'dropped_in_git' | 'not_in_git' | 'on_default_only';
  usedBy: string[];
}

export interface ITableReportEntry {
  coRelationId: string;
  name: string;
  reason: 'dropped_in_git' | 'not_updated';
  message: string;
}

export interface ITableNotice {
  organizationId?: string;
  userId?: string;
  branchName: string | null;
  missingTables: IMissingTable[];
  tableReport: ITableReportEntry[];
}

export interface IWorkspaceBranchesActions {
  dismissTableNotice: (list: 'missingTables' | 'tableReport') => void;
  holdTableNotice: (held: boolean) => void;
  initialize: (workspaceId: string) => Promise<void>;
  reinitialize: (workspaceId: string) => Promise<void>;
  fetchBranches: () => Promise<void>;
  createBranch: (
    name: string,
    sourceBranchId?: string | null,
    commitSha?: string,
    appId?: string,
    versionId?: string,
    confirmImport?: boolean,
    idempotencyKey?: string
  ) => Promise<unknown>;
  switchBranch: (branchId: string) => void;
  deleteBranch: (branchId: string) => Promise<void>;
  /** Tracks `isDeletingBranch` / `deleteBranchError`, and rethrows the error. */
  deleteWorkspaceBranch: (branchId: string) => Promise<{ success: true }>;
  pushWorkspace: (
    commitMessage: string,
    targetBranch?: string,
    options?: IPushOptions,
    scope?: string
  ) => Promise<unknown>;
  /** Pulls into `targetBranchId`, or the active branch when omitted. */
  pullWorkspace: (
    sourceBranch?: string,
    targetBranchId?: string
  ) => Promise<{ upToDate?: boolean; cancelled?: boolean } | undefined>;
  resolveConflicts: (resolutions: unknown, targetBranchId?: string) => Promise<unknown>;
  pullApp: (appId: string, tagSha?: string, tagName?: string, tagDescription?: string) => Promise<unknown>;
  pullModule: (moduleId: string, tagSha?: string, tagName?: string, tagDescription?: string) => Promise<unknown>;
  setPullingModuleComponentId: (componentId?: string | null) => void;
  setHasUnsyncedDatasources: (value: boolean) => void;
  setIsActiveTableUnsynced: (value: boolean) => void;
  setAppOpenPullSkipped: (value: unknown) => void;
  refreshUncommittedStatus: () => Promise<void>;
  fetchRemoteBranches: () => Promise<{ name: string }[]>;
  loadMoreRemoteBranches: () => void;
  checkForUpdates: (branch?: string) => Promise<{ latestCommit?: IWorkspaceCommit | null }>;
  /** Synchronous: answers from the branches already in the store (database first, then remote). */
  checkBranchExistsOnRemote: (branchName: string) => boolean;
  resetRemoteBranches: () => void;
  resetDeleteState: () => void;
  clearActiveBranchContext: () => void;
  reset: () => void;
}

// Partial: only the state read from TypeScript files is typed so far (the store is still JS).
// Add fields here as TS code needs them, and use this type for selectors in TS files.
export interface IWorkspaceBranchesStore {
  tableDropRequest: ITableDropRequest | null;
  tablesBehindRequest: ITablesBehindRequest | null;
  tableNotice: ITableNotice | null;
  tableNoticeHeld: boolean;
  branches: ICurrentBranch[];
  remoteBranches: { name: string }[];
  isPushing: boolean;
  isPulling: boolean;
  activeBranchId: string | null;
  isInitialized: boolean;
  isGitSyncConfigured: boolean;
  // False only when git is configured and its licence lapsed; true until the status loads.
  isGitSyncLicensed: boolean;
  isMultiBranchingEnabled: boolean;
  hasUnsyncedDatasources: boolean;
  isActiveTableUnsynced: boolean;
  branchHasUncommittedChanges: boolean;
  appOpenPullSkipped: unknown;
  orgGitConfig: IOrgGitConfig | null;
  currentBranch: ICurrentBranch | null;
  actions: IWorkspaceBranchesActions;
}

export interface IWorkspaceCommit {
  message?: string;
  author?: string;
  date?: string;
}
