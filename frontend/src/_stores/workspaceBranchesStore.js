import { create, zustandDevTools } from './utils';
import { workspaceBranchesService } from '@/_services/workspace_branches.service';
import { gitSyncService } from '@/_services/git_sync.service';
import { getBranchNameFromUrl, getTabBranch, setActiveBranch } from '@/_helpers/active-branch';
import { getGitRepoUrl, getGitDefaultBranch } from '@/_helpers/gitProviderConfig';
import { queryClient } from '@/_helpers/queryClient';
import { authenticationService } from '@/_services/authentication.service';
import { onGitTables, onTablesBehind } from '@/_services/gitTablesReport';

// The ToolJet Database page saves its open tabs and views per branch.
function forgetBranchTableState(branchId) {
  const organizationId = authenticationService.currentSessionValue?.current_organization_id;
  localStorage.removeItem(`tjdb-open-tabs:${organizationId}:${branchId}`);
  localStorage.removeItem(`tjdb-views:${organizationId}:${branchId}`);
}

// The tables a refused pull would drop, or null for any other failure.
function readTableDrops(error) {
  if (error?.statusCode !== 409) return null;
  try {
    const drops = JSON.parse(error?.data?.message)?.tableDrops;
    return drops?.length ? drops : null;
  } catch {
    return null;
  }
}

// What a push or pull said about tables, until the user closes it. Kept in sessionStorage because several flows
// reload the page right after.
const TABLE_NOTICE_KEY = 'git_tables_notice';

function readTableNotice() {
  try {
    return JSON.parse(sessionStorage.getItem(TABLE_NOTICE_KEY));
  } catch {
    return null;
  }
}

// Runs inside a push or pull that has already succeeded: a full or blocked storage must not fail it.
function keepTableNotice(notice) {
  try {
    if (notice) sessionStorage.setItem(TABLE_NOTICE_KEY, JSON.stringify(notice));
    else sessionStorage.removeItem(TABLE_NOTICE_KEY);
  } catch (error) {
    console.error('Failed to keep the tables notice:', error);
  }
  return { tableNotice: notice };
}

// Who is signed in, and where: a tab can outlive both.
function currentViewer() {
  const session = authenticationService.currentSessionValue;
  return { organizationId: session?.current_organization_id, userId: session?.current_user?.id };
}

export function isTableNoticeFor(notice, branch) {
  const { organizationId, userId } = currentViewer();
  return (
    notice.organizationId === organizationId && notice.userId === userId && notice.branchName === (branch?.name ?? null)
  );
}

const mergeBy = (key, before = [], after = []) => [
  ...new Map([...before, ...after].map((item) => [item[key], item])).values(),
];

// Puts a yes/no question in the store for the dialog that reads `key`. A newer question answers the older one with no.
function askUser(key, question) {
  return new Promise((resolve) => {
    useWorkspaceBranchesStore.getState()[key]?.answer(false);
    const answer = (confirmed) => {
      useWorkspaceBranchesStore.setState({ [key]: null });
      resolve(confirmed);
    };
    useWorkspaceBranchesStore.setState({ [key]: { ...question, answer } });
  });
}

const initialState = {
  // True while a flow still has a step to finish, so the tables notice waits for it.
  tableNoticeHeld: false,
  // { drops, answer(confirmed) } while a pull waits for the user to agree to the tables it would drop.
  tableDropRequest: null,
  // { tables, overwrites, answer(confirmed) } while a push waits for the user to agree to leave its tables out.
  tablesBehindRequest: null,
  branches: [],
  activeBranchId: null,
  currentBranch: null,
  isLoading: false,
  isInitialized: false,
  orgGitConfig: null,
  isPushing: false,
  isPulling: false,
  lastDatasourcePushAt: null,
  pullingModuleComponentId: null,
  remoteBranches: [],
  visibleCount: 10,
  hasMoreRemote: false,
  isDeletingBranch: false,
  deleteBranchError: null,
  hasUnsyncedDatasources: false,
  isActiveTableUnsynced: false,
  // True when anything on the active branch (an app, module, workflow or data source) is not yet in
  // git. One value for the whole branch, from the server, so every dashboard page shows the same
  // git status tag. Refreshed by refreshUncommittedStatus.
  branchHasUncommittedChanges: false,
  // Set when the builder opened an app that is behind the workspace pull commit but was not
  // updated because it has uncommitted changes: { appId, commitSha, commitMessage }. Drives the
  // AppBehindWorkspacePullModal; cleared when the user closes it.
  appOpenPullSkipped: null,
  // When false (single-branch mode) only the default branch is available; the UI hides feature
  // branches and disables branch create / switch. Defaults to true (multi-branch).
  isMultiBranchingEnabled: true,
  // Git-sync license/configuration state, sourced from the git-sync status API (not the license
  // store). isGitSyncConfigured = a provider is connected in the workspace (license-independent).
  // isGitSyncLicensed = the git-sync license is active. When configured && !licensed the editor is
  // frozen and the config page prompts the user to turn git off. Default licensed=true so we never
  // flash a frozen state before the status has loaded.
  isGitSyncConfigured: false,
  isGitSyncLicensed: true,
};

// Reads the multi-branching flag from the list() response (snake_case via the API interceptor,
// camelCase as a fallback). Defaults to true so non-git / older responses keep multi-branch UI.
function readMultiBranchingEnabled(data) {
  return data?.is_multi_branching_enabled ?? data?.isMultiBranchingEnabled ?? true;
}

// Git-sync configured/licensed flags from the git-sync status API. Licensed defaults to true when
// there's no status yet so the editor never flashes a frozen state before the status loads.
function readGitSyncLicenseState(gitStatus) {
  return {
    isGitSyncConfigured: !!(gitStatus?.is_git_sync_configured ?? gitStatus?.isGitSyncConfigured),
    isGitSyncLicensed: gitStatus ? !!(gitStatus?.git_sync_licensed ?? gitStatus?.gitSyncLicensed) : true,
  };
}

// The git-sync STATUS endpoint can be unavailable (5xx / network — see fetchGitState). The git
// CONFIG endpoint (getGitConfig) is never license-gated, so we use it to (a) reliably detect "a provider is connected" and (b) synthesize an orgGitConfig for the UI
// when the status payload is missing — so the dashboard still renders the git-sync UI (frozen).
function resolveGitConfigState(gitStatus, gitConfigResp) {
  const og = gitConfigResp?.organization_git || null;
  const providerConnected = !!(og?.git_https?.is_enabled || og?.git_lab?.is_enabled || og?.git_bitbucket?.is_enabled);

  let effectiveGitConfig = gitStatus || null;
  // Only synthesize when a provider is actually CONNECTED. A config row can exist with the provider
  // turned OFF (is_enabled=false) — in that case git sync is disabled and we must NOT render the
  // git UI, so leave orgGitConfig null.
  if (!effectiveGitConfig && og && providerConnected) {
    effectiveGitConfig = {
      id: og.id,
      git_type: og.git_type,
      repo_url: getGitRepoUrl(og),
      default_git_branch: getGitDefaultBranch(og) || 'main',
      is_branching_enabled: og.is_branching_enabled,
      is_git_sync_configured: providerConnected,
    };
  }

  const isGitSyncConfigured =
    !!(
      gitStatus?.is_git_sync_configured ??
      gitStatus?.isGitSyncConfigured ??
      gitStatus?.isEnabled ??
      gitStatus?.is_enabled
    ) || providerConnected;

  return { effectiveGitConfig, isGitSyncConfigured };
}

// Status first: a 200 with data means a provider is connected. Empty, 400 (provider off) and 404 (CE)
// mean git is off, so branches + config are skipped. Only an unexpected failure (5xx / network) falls
// back to the config endpoint, so a connected workspace is never mistaken for git-off.
async function fetchGitState(workspaceId) {
  let statusFailed = false;
  let statusCode;
  const gitStatus = await gitSyncService.getGitStatus(workspaceId).catch((e) => {
    statusFailed = true;
    statusCode = e?.statusCode;
    return null;
  });
  const isGitOff = statusFailed ? [400, 404].includes(statusCode) : !gitStatus;
  const gitConfigResp =
    !gitStatus && !isGitOff ? await gitSyncService.getGitConfig(workspaceId).catch(() => null) : null;
  const { effectiveGitConfig, isGitSyncConfigured } = resolveGitConfigState(gitStatus || null, gitConfigResp);
  const branchData = isGitSyncConfigured ? await workspaceBranchesService.list().catch(() => null) : null;
  return { gitStatus: gitStatus || null, branchData, effectiveGitConfig, isGitSyncConfigured };
}

// Helper to resolve current branch from branches list + active ID
function resolveCurrentBranch(branches, activeBranchId) {
  if (!branches || branches.length === 0) return null;
  // Try matching by activeBranchId
  if (activeBranchId) {
    const match = branches.find((b) => b.id === activeBranchId);
    if (match) return match;
  }
  // Fallback: find the default branch
  const defaultBranch = branches.find((b) => b.is_default || b.isDefault);
  if (defaultBranch) return defaultBranch;
  // Ultimate fallback: first branch
  return branches[0] || null;
}

// Resolve the active branch: URL → this tab's last branch → server last-used/default.
function resolveActiveBranch(branches, serverActiveBranchId) {
  if (!branches || branches.length === 0) return null;
  const urlName = getBranchNameFromUrl();
  const byUrl = urlName && branches.find((b) => b.name === urlName);
  if (byUrl) return byUrl;
  const tabBranchId = getTabBranch()?.id;
  const byTab = tabBranchId && branches.find((b) => b.id === tabBranchId);
  if (byTab) return byTab;
  return resolveCurrentBranch(branches, serverActiveBranchId);
}

// The status response also carries the branch's workspace pull commit (X), which a push or pull
// moves; copy it onto the branch so the dashboard git tag names the current commit without a
// branch refetch. Undefined (an older server) leaves the branch as it is. Both casings are set:
// commitFromBranch reads whichever the branch row carries.
function withWorkspacePullCommit(state, branchId, pulled) {
  if (pulled === undefined) return {};
  const sha = pulled?.sha ?? null;
  const message = pulled?.message ?? null;
  const at = pulled?.at ?? null;
  const apply = (branch) =>
    branch?.id === branchId
      ? {
          ...branch,
          workspace_pull_commit_sha: sha,
          workspace_pull_commit_message: message,
          workspace_pull_at: at,
          workspacePullCommitSha: sha,
          workspacePullCommitMessage: message,
          workspacePullAt: at,
        }
      : branch;
  return { currentBranch: apply(state.currentBranch), branches: (state.branches || []).map(apply) };
}

export const useWorkspaceBranchesStore = create(
  zustandDevTools(
    (set, get) => ({
      ...initialState,
      // Not in initialState: a reset must not lose it.
      tableNotice: readTableNotice(),

      actions: {
        addTableNotice(result, { branchId, branchName } = {}) {
          const missingTables = result.missingTables ?? [];
          const tableReport = result.tableReport ?? [];
          if (!missingTables.length && !tableReport.length) return;
          const { branches, currentBranch, tableNotice } = get();
          const name = branchName ?? branches.find((b) => b.id === branchId)?.name ?? currentBranch?.name ?? null;
          const from = { ...currentViewer(), branchName: name };
          const before = tableNotice && isTableNoticeFor(tableNotice, { name }) ? tableNotice : null;
          set(
            keepTableNotice({
              ...from,
              missingTables: mergeBy('id', before?.missingTables, missingTables),
              tableReport: mergeBy('coRelationId', before?.tableReport, tableReport),
            })
          );
        },

        // `list` is 'missingTables' or 'tableReport'.
        dismissTableNotice(list) {
          const notice = { ...get().tableNotice, [list]: [] };
          set(keepTableNotice(notice.missingTables?.length || notice.tableReport?.length ? notice : null));
        },

        holdTableNotice(held) {
          set({ tableNoticeHeld: held });
        },

        async initialize(workspaceId) {
          if (get().isInitialized) return;
          set({ isLoading: true });
          try {
            // Git is "on" whenever a provider is CONNECTED (license-independent) — falls back to the
            // config endpoint when the status endpoint is unavailable — so a configured-but-unlicensed
            // workspace still renders the git-sync UI (branch selector, etc.), just frozen.
            const { branchData, gitStatus, effectiveGitConfig, isGitSyncConfigured } = await fetchGitState(workspaceId);
            const branches = branchData?.branches || [];
            const isGitSyncEnabled = isGitSyncConfigured;
            const serverActiveBranchId = branchData?.active_branch_id || branchData?.activeBranchId || null;
            // URL (`?branch=<name>`) is the source of truth; fall back to server active/default.
            const currentBranch = isGitSyncEnabled ? resolveActiveBranch(branches, serverActiveBranchId) : null;

            // Cache the id (for API calls) and reflect the name into the URL — always-show,
            // including the default branch. null clears both for non-git workspaces.
            setActiveBranch(isGitSyncEnabled ? currentBranch : null);

            set({
              branches,
              activeBranchId: isGitSyncEnabled ? currentBranch?.id || null : null,
              currentBranch: isGitSyncEnabled ? currentBranch : null,
              isMultiBranchingEnabled: isGitSyncEnabled && readMultiBranchingEnabled(branchData),
              orgGitConfig: effectiveGitConfig,
              ...readGitSyncLicenseState(gitStatus),
              // "Configured" comes from the resolver (status OR config endpoint) so the dashboard git
              // controls + data-source lock stay consistent with the branch selector.
              isGitSyncConfigured,
              isLoading: false,
              isInitialized: true,
            });
          } catch (error) {
            set({ isLoading: false, isInitialized: true });
          }
        },

        async fetchBranches() {
          // Mirror initialize: no branches without git sync. Fetching on a non-git workspace would
          // also pick up the default branch and stamp ?branch=main on the URL.
          if (!get().isGitSyncConfigured) return;
          try {
            const data = await workspaceBranchesService.list();
            const branches = data?.branches || [];
            const serverActiveBranchId = data?.active_branch_id || data?.activeBranchId || null;
            // URL is the source of truth; fall back to server active/default.
            const currentBranch = resolveActiveBranch(branches, serverActiveBranchId);
            setActiveBranch(currentBranch);
            set({
              branches,
              activeBranchId: currentBranch?.id || null,
              currentBranch,
              isMultiBranchingEnabled: readMultiBranchingEnabled(data),
            });
          } catch (error) {
            console.error('Failed to fetch branches:', error);
          }
        },

        async createBranch(name, sourceBranchId, commitSha, appId, versionId, confirmImport, idempotencyKey) {
          const newBranch = await workspaceBranchesService.create(
            name,
            sourceBranchId,
            commitSha,
            appId,
            versionId,
            confirmImport,
            idempotencyKey
          );
          await get().actions.fetchBranches();
          return newBranch;
        },

        async switchBranch(branchId) {
          // Branch is tracked client-side (URL). We only ping the backend to persist this as the
          // user's last-used branch for the workspace (restored on next login) — fire-and-forget,
          // never blocks the switch.
          const branches = get().branches;
          const currentBranch = branches.find((b) => b.id === branchId) || null;
          if (currentBranch) {
            setActiveBranch(currentBranch);
          }
          // Clear the old branch's status; the header re-reads it for the new branch.
          set({ activeBranchId: branchId, currentBranch, branchHasUncommittedChanges: false });
          workspaceBranchesService.switchBranch(branchId).catch(() => {
            /* best-effort last-branch persistence */
          });
        },

        async deleteBranch(branchId) {
          await workspaceBranchesService.deleteBranch(branchId);
          forgetBranchTableState(branchId);
          await get().actions.fetchBranches();
        },

        async deleteWorkspaceBranch(branchId) {
          set({ isDeletingBranch: true, deleteBranchError: null });
          try {
            await workspaceBranchesService.deleteBranch(branchId);
            forgetBranchTableState(branchId);
            set({ isDeletingBranch: false });
            return { success: true };
          } catch (err) {
            const message = err?.error || err?.message || 'Failed to delete branch';
            set({ isDeletingBranch: false, deleteBranchError: message });
            throw err;
          }
        },

        async pushWorkspace(commitMessage, targetBranch, options = {}, scope) {
          set({ isPushing: true });
          try {
            const branchId = get().activeBranchId;
            const result = await workspaceBranchesService.pushWorkspace(commitMessage, targetBranch, branchId, {
              ...options,
              ...(scope && { scope }),
            });
            set({
              isPushing: false,
              ...(scope === 'datasource' && {
                ...(options.onlyUnsyncedDatasources && { hasUnsyncedDatasources: false }),
                lastDatasourcePushAt: Date.now(),
              }),
            });
            get().actions.refreshUncommittedStatus();
            return result;
          } catch (error) {
            set({ isPushing: false });
            throw error;
          }
        },

        // Resolves `{ cancelled: true }` when the user keeps the tables: nothing was pulled then.
        async pullWorkspace(sourceBranch, targetBranchId) {
          set({ isPulling: true });
          const branchId = targetBranchId || get().activeBranchId;
          try {
            let approved = [];
            for (;;) {
              try {
                const result = await workspaceBranchesService.pullWorkspace(sourceBranch, branchId, approved);
                set({ isPulling: false });
                get().actions.refreshUncommittedStatus();
                return result;
              } catch (error) {
                const drops = readTableDrops(error);
                if (!drops) throw error;
                if (!(await askUser('tableDropRequest', { drops }))) {
                  set({ isPulling: false });
                  return { cancelled: true };
                }
                approved = [...new Set([...approved, ...drops.map((drop) => drop.dropId)])];
                set({ isPulling: true });
              }
            }
          } catch (error) {
            set({ isPulling: false });
            throw error;
          }
        },

        async resolveConflicts(resolutions, targetBranchId) {
          const branchId = targetBranchId || get().activeBranchId;
          return workspaceBranchesService.resolveConflicts(resolutions, branchId);
        },

        async pullApp(appId, tagSha, tagName, tagDescription) {
          set({ isPulling: true });
          try {
            const branchId = get().activeBranchId;
            const result = await workspaceBranchesService.pullApp(appId, branchId, tagSha, tagName, tagDescription);
            set({ isPulling: false });
            return result;
          } catch (error) {
            set({ isPulling: false });
            throw error;
          }
        },

        async pullModule(moduleId, tagSha, tagName, tagDescription) {
          set({ isPulling: true });
          try {
            const branchId = get().activeBranchId;
            const result = await workspaceBranchesService.pullModule(
              moduleId,
              tagSha,
              tagName,
              tagDescription,
              branchId
            );
            set({ isPulling: false });
            return result;
          } catch (error) {
            set({ isPulling: false });
            throw error;
          }
        },

        setPullingModuleComponentId(componentId) {
          set({ pullingModuleComponentId: componentId ?? null });
        },

        setHasUnsyncedDatasources(value) {
          set({ hasUnsyncedDatasources: value });
        },

        setIsActiveTableUnsynced(value) {
          set({ isActiveTableUnsynced: value });
        },

        setAppOpenPullSkipped(value) {
          set({ appOpenPullSkipped: value ?? null });
        },

        // Re-reads the active branch's uncommitted status. A response for a branch the user has
        // since switched away from is dropped; a failure leaves the last known value in place.
        async refreshUncommittedStatus() {
          const branchId = get().activeBranchId;
          if (!branchId) {
            set({ branchHasUncommittedChanges: false });
            return;
          }
          try {
            const data = await workspaceBranchesService.getUncommittedStatus(branchId);
            if (get().activeBranchId !== branchId) return;
            set({
              branchHasUncommittedChanges: !!(data?.has_uncommitted_changes ?? data?.hasUncommittedChanges),
              ...withWorkspacePullCommit(get(), branchId, data?.workspacePullCommit ?? data?.workspace_pull_commit),
            });
          } catch (error) {
            console.error('Failed to fetch branch uncommitted status:', error);
          }
        },

        async fetchRemoteBranches() {
          try {
            const result = await workspaceBranchesService.listRemoteBranches();
            const branches = result?.branches || [];
            set({
              remoteBranches: branches,
              visibleCount: 10,
              hasMoreRemote: branches.length > 10,
            });
            return branches;
          } catch (error) {
            console.error('Failed to fetch remote branches:', error);
            return [];
          }
        },

        loadMoreRemoteBranches() {
          const { remoteBranches, visibleCount } = get();
          const newCount = visibleCount + 10;
          set({ visibleCount: newCount, hasMoreRemote: newCount < remoteBranches.length });
        },

        async checkForUpdates(branch) {
          return await workspaceBranchesService.checkForUpdates(branch);
        },

        checkBranchExistsOnRemote(branchName) {
          // Full list is already in store — check DB branches first, then remote
          if (get().branches.some((b) => b.name === branchName)) return true;
          return get().remoteBranches.some((b) => b.name === branchName);
        },

        resetRemoteBranches() {
          set({ remoteBranches: [], visibleCount: 10, hasMoreRemote: false });
        },

        resetDeleteState() {
          set({ isDeletingBranch: false, deleteBranchError: null });
        },

        clearActiveBranchContext() {
          setActiveBranch(null);
          set({ activeBranchId: null, currentBranch: null });
        },

        reset() {
          get().tableDropRequest?.answer(false);
          get().tablesBehindRequest?.answer(false);
          setActiveBranch(null);
          set(initialState);
        },

        async reinitialize(workspaceId) {
          get().tableDropRequest?.answer(false);
          get().tablesBehindRequest?.answer(false);
          set({ ...initialState, isLoading: true });
          try {
            const { branchData, gitStatus, effectiveGitConfig, isGitSyncConfigured } = await fetchGitState(workspaceId);
            const branches = branchData?.branches || [];
            const isGitSyncEnabled = isGitSyncConfigured;
            const serverActiveBranchId = branchData?.active_branch_id || branchData?.activeBranchId || null;
            // URL (`?branch=<name>`) is the source of truth; fall back to server active/default.
            const currentBranch = isGitSyncEnabled ? resolveActiveBranch(branches, serverActiveBranchId) : null;

            setActiveBranch(isGitSyncEnabled ? currentBranch : null);

            set({
              branches,
              activeBranchId: isGitSyncEnabled ? currentBranch?.id || null : null,
              currentBranch: isGitSyncEnabled ? currentBranch : null,
              isMultiBranchingEnabled: isGitSyncEnabled && readMultiBranchingEnabled(branchData),
              orgGitConfig: effectiveGitConfig,
              ...readGitSyncLicenseState(gitStatus),
              // "Configured" comes from the resolver (status OR config endpoint) so the dashboard git
              // controls + data-source lock stay consistent with the branch selector.
              isGitSyncConfigured,
              isLoading: false,
              isInitialized: true,
            });
          } catch (error) {
            set({ isLoading: false, isInitialized: true });
          }
        },
      },
    }),
    { name: 'Workspace Branches' }
  )
);

// ToolJet Database tables, rows and schema are separate per branch, but cached by table id, which branches share.
// Dropped here so a switch made on any page leaves nothing of the old branch behind.
useWorkspaceBranchesStore.subscribe((state, previous) => {
  if (state.activeBranchId === previous.activeBranchId) return;
  queryClient.removeQueries({ queryKey: ['tjdb'] });
  // The push asked about belongs to the branch just left.
  state.tablesBehindRequest?.answer(false);
  // The notice goes with the branch and workspace it came from. Judged only on a change: a push can report before the
  // page has moved to the branch it pushed to.
  const { tableNotice, currentBranch } = state;
  if (tableNotice && currentBranch && !isTableNoticeFor(tableNotice, currentBranch)) {
    useWorkspaceBranchesStore.setState(keepTableNotice(null));
  }
});

onGitTables((result, from) => useWorkspaceBranchesStore.getState().actions.addTableNotice?.(result, from));

onTablesBehind((behind) => askUser('tablesBehindRequest', behind));
