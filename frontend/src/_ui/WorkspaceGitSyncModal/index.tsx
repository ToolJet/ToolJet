import React, { useState, useEffect, useRef } from 'react';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { workspaceBranchesService } from '@/_services/workspace_branches.service';
import { setActiveBranch } from '@/_helpers/active-branch';
import { toast } from 'react-hot-toast';
import { JOB_COPY } from '@/_helpers/backgroundJobs';
import { showActionToast } from '@/_components/NotificationCenter/NotificationToast';
import { PullConflictModal } from '@/_ui/WorkspaceBranchDropdown/WorkspacePullConflictModal';
import { AlertTriangle, RefreshCcw, GitBranch, GitCommit, ArrowUp, ArrowDown, X } from 'lucide-react';
// @ts-expect-error uuid v8 has no bundled TypeScript declarations.
import { v4 as uuidv4 } from 'uuid';
import { UncommittedChangesPullModal, parseUncommittedChangesConflict } from './UncommittedChangesPullModal';

import type { IWorkspaceBranchesStore, IWorkspaceCommit } from '@/_stores/types/workspaceBranchesStore';
import {
  Dialog,
  DialogContent,
  DialogBody,
  DialogFooter,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/Rocket/Dialog/Dialog';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/Rocket/Tabs/Tabs';
import { Input } from '@/components/ui/Rocket/Input/Input';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/Rocket/Select/Select';
import { Button } from '@/components/ui/Rocket/Button/Button';
import { Spinner } from '@/components/ui/Rocket/Spinner/Spinner';
import { TruncatingText } from '@/components/ui/Rocket/TruncatingText/TruncatingText';
import { Tooltip, TooltipProvider, TooltipTrigger, TooltipContent } from '@/components/ui/Rocket/Tooltip/Tooltip';

interface Props {
  initialTab?: string;
  allowPush?: boolean;
  pushOnly?: boolean;
  onClose: () => void;
}

const UPDATE_STATUS = {
  AVAILABLE: 'AVAILABLE',
  UNAVAILABLE: 'UNAVAILABLE',
  FETCHING: 'FETCHING',
  NONE: 'NONE',
};

export function WorkspaceGitSyncModal({ initialTab = 'push', allowPush = false, pushOnly = false, onClose }: Props) {
  const commitInputRef = useRef<HTMLInputElement>(null);
  const [commitMessage, setCommitMessage] = useState('');
  const [activeTab, setActiveTab] = useState(initialTab);
  const [checkingForUpdate, setCheckingForUpdate] = useState({
    visible: true,
    message: 'Check for updates',
    status: UPDATE_STATUS.NONE,
  });
  const [latestCommit, setLatestCommit] = useState<IWorkspaceCommit | null>(null);
  const [isLatestCommitLoading, setIsLatestCommitLoading] = useState(false);
  const [latestCommitFetched, setLatestCommitFetched] = useState(false);
  const [selectedBranch, setSelectedBranch] = useState('');
  const [actionChoiceMode, setActionChoiceMode] = useState(false);
  const [pullConflictGroups, setPullConflictGroups] = useState<any[] | null>(null);
  const [multiDraftResources, setMultiDraftResources] = useState<any[]>([]);
  // New key per modal mount (this component is mounted only while the modal is open)
  const idempotencyKeyRef = useRef(uuidv4());
  const [uncommittedChangesResources, setUncommittedChangesResources] =
    useState<ReturnType<typeof parseUncommittedChangesConflict>>(null);

  const {
    orgGitConfig,
    branches,
    currentBranch,
    isPushing,
    isPulling,
  }: Pick<IWorkspaceBranchesStore, 'orgGitConfig' | 'branches' | 'currentBranch' | 'isPushing' | 'isPulling'> =
    useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => ({
      orgGitConfig: state.orgGitConfig,
      branches: state.branches || [],
      currentBranch: state.currentBranch,
      isPushing: state.isPushing,
      isPulling: state.isPulling,
    }));
  const actions: IWorkspaceBranchesStore['actions'] = useWorkspaceBranchesStore(
    (state: IWorkspaceBranchesStore) => state.actions
  );

  const repoUrl = orgGitConfig?.repo_url || orgGitConfig?.repoUrl || '';
  const defaultGitBranch = orgGitConfig?.default_git_branch || orgGitConfig?.defaultGitBranch || 'main';
  const gitType = orgGitConfig?.git_type || orgGitConfig?.gitType || 'github_https';
  const currentBranchName = currentBranch?.name || defaultGitBranch;
  // Push (commit) is offered only when the caller allows it — i.e. single-branch mode on the
  // data-sources dashboard, where data sources are pushed from the workspace. Everywhere else
  // the modal is pull-only: multi-branch mode (all pages) and the apps/modules dashboard in
  // single-branch mode. When push isn't allowed we hide the push/pull tabs and show pull only.

  const gitSyncUrl = (() => {
    if (gitType === 'gitlab') return repoUrl;
    return repoUrl;
  })();

  // Set initial selected branch to current branch
  useEffect(() => {
    if (!selectedBranch && currentBranchName) {
      setSelectedBranch(currentBranchName);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentBranchName]);

  // Populate remote branches on mount so the pull dropdown has up-to-date options
  useEffect(() => {
    actions.fetchRemoteBranches();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-check when selected branch changes (only if we already have results and not in action choice)
  useEffect(() => {
    if (selectedBranch && checkingForUpdate?.status === UPDATE_STATUS.AVAILABLE && !actionChoiceMode) {
      checkForUpdates();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBranch]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || isPushing || isPulling) return;
      if (activeTab === 'push' && commitMessage.trim()) {
        handlePush();
      } else if (activeTab === 'pull' && checkingForUpdate?.status === UPDATE_STATUS.AVAILABLE && !actionChoiceMode) {
        handlePull();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [activeTab, commitMessage, isPushing, isPulling, checkingForUpdate, actionChoiceMode]);

  const checkForUpdates = () => {
    setCheckingForUpdate({
      visible: true,
      message: 'Checking...',
      status: UPDATE_STATUS.FETCHING,
    });

    // Fetch remote branches and check for updates in parallel
    Promise.all([actions.checkForUpdates(selectedBranch || currentBranchName), actions.fetchRemoteBranches()])
      .then(() => {
        // Always show dropdown after check, regardless of whether updates exist
        setCheckingForUpdate({
          visible: false,
          message: '',
          status: UPDATE_STATUS.AVAILABLE,
        });
      })
      .catch((error) => {
        toast.error(error?.error || error?.message || 'Failed to check for updates');
        setCheckingForUpdate({
          visible: true,
          message: 'Check for updates',
          status: UPDATE_STATUS.NONE,
        });
      });
  };

  const getAppIdFromUrl = () => {
    const match = window.location.pathname.match(/\/[^/]+\/apps\/([^/]+)/);
    return match ? match[1] : null;
  };

  const handleImportBranch = async () => {
    useWorkspaceBranchesStore.setState({ isPulling: true });
    try {
      // Check if branch already exists locally — if so, update it; if not, create it
      const existingBranch = branches.find((b) => b.name === selectedBranch);
      let branchId;

      if (existingBranch) {
        branchId = existingBranch.id;
      } else {
        // created by a background job — the completion toast offers the switch
        await actions.createBranch(
          selectedBranch,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          idempotencyKeyRef.current
        );
        idempotencyKeyRef.current = uuidv4();
        showActionToast({ type: 'info', message: JOB_COPY.branchImportStarted, action: undefined });
        onClose();
        return;
      }

      // Switch to the target branch — pass appId for co_relation_id resolution
      const appId = getAppIdFromUrl();
      const switchResult = await workspaceBranchesService.switchBranch(branchId, appId);

      // Also update localStorage + workspace store
      const branchObj = existingBranch || { id: branchId, name: selectedBranch };
      setActiveBranch(branchObj);
      useWorkspaceBranchesStore.setState({
        activeBranchId: branchId,
        currentBranch: branchObj,
      });

      // Pull from that branch (now active) — creates stubs for all apps
      const pulled = await actions.pullWorkspace();
      // The page reloads below, which would take a toast with it: App shows this one on the next page.
      sessionStorage.setItem(
        'sync_success_toast',
        pulled?.cancelled ? 'Nothing was pulled' : `Imported ${selectedBranch} successfully`
      );
      onClose();

      // Navigate based on whether the current app exists in the target branch
      const resolvedAppId = switchResult?.resolvedAppId || switchResult?.resolved_app_id;
      const pathParts = window.location.pathname.split('/');
      if (resolvedAppId && appId) {
        window.location.href = `/${pathParts[1]}/apps/${resolvedAppId}`;
      } else if (appId) {
        // Current app doesn't exist in that branch — go to homepage
        window.location.href = `/${pathParts[1]}`;
      } else {
        // Already on homepage — just reload
        window.location.reload();
      }
    } catch (error: any) {
      if (error?.statusCode === 409) {
        const uncommittedResources = parseUncommittedChangesConflict(error);
        if (uncommittedResources) {
          setUncommittedChangesResources(uncommittedResources);
          return;
        }
        try {
          const parsed = JSON.parse(error?.data?.message || error?.error || '{}');
          if (parsed?.conflictGroups?.length || parsed?.multiDraftResources?.length) {
            setPullConflictGroups(parsed.conflictGroups || []);
            setMultiDraftResources(parsed.multiDraftResources || []);
            return;
          }
        } catch {
          /* fall through to generic toast */
        }
      }
      toast.error(error?.error || error?.message || 'Import failed');
    } finally {
      useWorkspaceBranchesStore.setState({ isPulling: false });
    }
  };

  const handleContinue = async () => {
    await handleImportBranch();
  };

  const formatCommitDate = (dateString?: string) => {
    if (!dateString) return 'Unknown date';
    const date = new Date(dateString);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
    const day = date.getDate();
    const month = months[date.getMonth()];
    let hours = date.getHours();
    const minutes = date.getMinutes();
    const ampm = hours >= 12 ? 'pm' : 'am';
    hours = hours % 12 || 12;
    const minutesStr = minutes < 10 ? `0${minutes}` : minutes;
    return `${day} ${month}, ${hours}:${minutesStr}${ampm}`;
  };

  const handleCommitChange = (e: React.ChangeEvent<HTMLInputElement>) => setCommitMessage(e.target.value);

  const handlePush = async () => {
    if (!commitMessage.trim()) {
      toast.error('Commit message is required');
      return;
    }
    const pushScope = window.location.pathname.includes('data-sources') ? 'datasource' : 'app';
    try {
      await actions.pushWorkspace(commitMessage, undefined, {}, pushScope);
      // toast.success('Changes pushed successfully');
      toast.success('Commit was pushed to git successfully!');
      onClose();
    } catch (error: any) {
      if (error?.statusCode === 409) {
        try {
          const parsed = JSON.parse(error?.data?.message || error?.error || '{}');
          if (parsed?.conflictGroups?.length || parsed?.multiDraftResources?.length) {
            setPullConflictGroups(parsed.conflictGroups || []);
            setMultiDraftResources(parsed.multiDraftResources || []);
            return;
          }
        } catch {
          /* fall through to generic toast */
        }
      }
      toast.error(error?.error || error?.message || 'Push failed');
    }
  };

  const handlePull = async () => {
    try {
      // Pull hydrates in the background — reloading now would only show stale data
      const result = await actions.pullWorkspace();
      if (result?.cancelled) return;
      // Server skips the pull when the remote HEAD hasn't moved since the last full pull
      if (result?.upToDate) {
        toast.success(`Already up to date. There are no new commits on ${currentBranchName} to pull.`);
      } else {
        toast.success('Pulling latest changes.');
      }
      onClose();
    } catch (error: any) {
      if (error?.statusCode === 409) {
        const uncommittedResources = parseUncommittedChangesConflict(error);
        if (uncommittedResources) {
          setUncommittedChangesResources(uncommittedResources);
          return;
        }
        try {
          const parsed = JSON.parse(error?.data?.message || error?.error || '{}');
          if (parsed?.conflictGroups?.length || parsed?.multiDraftResources?.length) {
            setPullConflictGroups(parsed.conflictGroups || []);
            setMultiDraftResources(parsed.multiDraftResources || []);
            return;
          }
        } catch {
          /* fall through to generic toast */
        }
      }
      toast.error(error?.error || error?.message || 'Pull failed');
    }
  };

  const handleResolveConflicts = async (resolutions: unknown) => {
    try {
      await actions.resolveConflicts(resolutions);
      setPullConflictGroups(null);
      setMultiDraftResources([]);
      onClose();
      // resolveConflicts hydrates the affected apps server-side (isSynced, content),
      // but the app builder/homepage's in-memory state doesn't know that happened —
      // reload so the UI reflects it immediately instead of on next manual refresh.
      // A toast fired now would be destroyed by the reload before it's visible, so
      // persist it and let App.jsx's componentDidMount show it once the fresh page mounts.
      sessionStorage.setItem('sync_success_toast', 'Resource(s) synced successfully!');
      window.location.reload();
    } catch (error: any) {
      toast.error(error?.error || error?.message || 'Failed to resolve conflicts');
    }
  };

  const branchExistsLocally = branches.some((b) => b.name === selectedBranch);

  // ---- Confirmation view for importing a different branch ----
  const renderImportConfirmation = () => (
    <div className="tw-font-body-default">
      <p>
        {branchExistsLocally ? (
          <>
            <strong>{selectedBranch}</strong> branch already exists in ToolJet. Pulling this will update it with the
            latest commit from git. Do you want to proceed?
          </>
        ) : (
          <>
            <strong>{selectedBranch}</strong> branch does not exist in ToolJet, pulling this will import it as a new
            branch with the latest commit. Do you want to proceed?
          </>
        )}
      </p>
    </div>
  );

  const onViewLatestCommit = () => {
    const branch = activeTab === 'push' ? currentBranchName : selectedBranch || currentBranchName;
    setIsLatestCommitLoading(true);
    actions
      .checkForUpdates(branch)
      .then((data) => {
        setLatestCommit(data?.latestCommit || null);
        setLatestCommitFetched(true);
      })
      .catch((error) => {
        toast.error(error?.error || error?.message || 'Failed to fetch latest commit');
        setLatestCommitFetched(false);
      })
      .finally(() => {
        setIsLatestCommitLoading(false);
      });
  };

  const resetLatestCommit = () => {
    setLatestCommit(null);
    setLatestCommitFetched(false);
  };

  // ---- Pull section content ----
  const renderPullSection = () => (
    <div className="tw-w-full">
      <form noValidate className="tw-flex tw-w-full tw-items-start">
        <div className="tw-flex tw-flex-col tw-w-full tw-gap-3">
          {/* PULL INTO */}
          <div className="tw-flex tw-items-center tw-gap-2">
            <span className="tw-font-title-default">Pull into</span>
            <span className="tw-inline-flex tw-items-center tw-gap-1 tw-rounded tw-bg-background-accent-weak tw-px-2 tw-py-1">
              <GitBranch size={14} className="tw-text-icon-accent" />
              {currentBranchName}
            </span>
          </div>

          {/* PULL FROM */}
          <div className="tw-flex tw-flex-col tw-gap-1">
            <label
              className="tw-font-title-default"

              data-cy="pull-from-label"
            >
              Pull from
            </label>
            <Select value={currentBranchName} onValueChange={() => {}} disabled>
              <SelectTrigger data-cy="branch-select">
                <SelectValue>{currentBranchName}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={currentBranchName}>{currentBranchName}</SelectItem>
              </SelectContent>
            </Select>
            <div className="tw-font-body-small tw-text-text-placeholder">
              Apps can only be pulled from the same branch
            </div>
          </div>

          {/* LATEST COMMIT */}
          <div className="tw-w-full">
            <div className="tw-mb-2 tw-font-body-small tw-text-text-medium">LATEST COMMIT</div>
            {!latestCommitFetched && !isLatestCommitLoading && (
              <div
                onClick={onViewLatestCommit}
                className="tw-flex tw-items-center tw-justify-center tw-gap-1 tw-min-h-14 tw-rounded-md tw-border tw-border-dashed tw-border-border-default tw-cursor-pointer"
              >
                <RefreshCcw width="14" height="14" />
                <span className="tw-font-title-default" data-cy="view-latest-commit-label">
                  View latest commit
                </span>
              </div>
            )}
            {isLatestCommitLoading && (
              <div className="tw-flex tw-items-center tw-justify-center tw-min-h-14 tw-rounded-md tw-border tw-border-dashed tw-border-border-default">
                <Spinner />
              </div>
            )}
            {latestCommitFetched && latestCommit && (
              <div className="tw-flex tw-w-full">
                <div className="tw-flex tw-w-full tw-gap-1.5 tw-items-start">
                  <div className="tw-shrink-0">
                    <GitCommit size={20} />
                  </div>
                  <div className="tw-flex tw-flex-col tw-gap-1 tw-min-w-0 tw-flex-1">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="tw-line-clamp-2 tw-font-title-default">
                          {latestCommit.message || 'No message'}
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>{latestCommit.message || 'No message'}</TooltipContent>
                    </Tooltip>
                    <div className="tw-font-body-default tw-text-text-medium">
                      By {latestCommit.author || 'Unknown'} | {formatCommitDate(latestCommit.date)}
                    </div>
                  </div>
                </div>
              </div>
            )}
            {latestCommitFetched && !latestCommit && (
              <div className="tw-flex tw-w-full tw-gap-2 tw-items-start tw-rounded-md tw-border tw-border-dashed tw-border-border-default tw-p-3">
                <AlertTriangle size={20} className="tw-shrink-0 tw-text-icon-warning" />
                <div className="tw-flex tw-flex-col tw-gap-0.5">
                  <div className="tw-font-title-default">No commits yet</div>
                  <div className="tw-font-body-default tw-text-text-placeholder">
                    Sync apps to your git repo and never lose progress
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* INFO ALERT */}
          <div className="tw-flex tw-gap-2 tw-items-start tw-rounded-md tw-bg-background-accent-weak tw-p-2">
            <AlertTriangle size={16} className="tw-text-icon-accent tw-shrink-0" />
            <span>
              The latest commit across <strong>all resources</strong> in this branch will be pulled
            </span>
          </div>
        </div>
      </form>
    </div>
  );

  // ---- Push section content ----
  const renderPushSection = () => (
    <form noValidate onSubmit={(e) => e.preventDefault()}>
      <div className="tw-w-full tw-mb-2">
        <div className="tw-flex tw-flex-col tw-w-full tw-items-start">
          <div className="tw-w-full tw-mb-2">
            <label className="tw-font-title-default" data-cy="commit-message-label">
              Commit message
            </label>
            <div className="tw-w-full">
              <Input
                ref={commitInputRef}
                onChange={handleCommitChange}
                type="text"
                value={commitMessage ?? ''}
                placeholder="Briefly describe the changes you've made"
                className="tw-w-full"
                data-cy="commit-message-input"
                autoFocus
              />
            </div>
          </div>

          <div className="tw-w-full tw-mt-2">
            <div className="tw-mb-2 tw-font-body-small tw-text-text-medium">LATEST COMMIT</div>
            {!latestCommitFetched && !isLatestCommitLoading && (
              <div
                onClick={onViewLatestCommit}
                className="tw-flex tw-items-center tw-justify-center tw-gap-1 tw-min-h-14 tw-rounded-md tw-border tw-border-dashed tw-border-border-default tw-cursor-pointer"
              >
                <RefreshCcw width="14" height="14" />
                <span className="tw-font-title-default" data-cy="view-latest-commit-label">
                  View latest commit
                </span>
              </div>
            )}
            {isLatestCommitLoading && (
              <div className="tw-flex tw-items-center tw-justify-center tw-min-h-14 tw-rounded-md tw-border tw-border-dashed tw-border-border-default">
                <Spinner />
              </div>
            )}
            {latestCommitFetched && latestCommit && (
              <div className="tw-flex tw-gap-1.5 tw-w-full">
                <div className="tw-shrink-0">
                  <GitCommit size={20} />
                </div>
                <div className="tw-flex tw-flex-col tw-gap-1 tw-min-w-0 tw-flex-1">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="tw-line-clamp-2 tw-font-title-default">
                        {latestCommit.message || 'No message'}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>{latestCommit.message || 'No message'}</TooltipContent>
                  </Tooltip>
                  <div className="tw-font-body-default tw-text-text-medium">
                    By {latestCommit.author || 'Unknown'} | {formatCommitDate(latestCommit.date)}
                  </div>
                </div>
              </div>
            )}
            {latestCommitFetched && !latestCommit && (
              <div className="tw-flex tw-w-full tw-gap-2 tw-items-start tw-rounded-md tw-border tw-border-dashed tw-border-border-default tw-p-3">
                <AlertTriangle size={20} className="tw-shrink-0 tw-text-icon-warning" />
                <div className="tw-flex tw-flex-col tw-gap-0.5">
                  <div className="tw-font-title-default">No commits yet</div>
                  <div className="tw-font-body-default tw-text-text-placeholder">
                    This will be your first commit to the repository.
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </form>
  );

  // ---- Push/Pull tab header (feature branches only) ----
  const renderPushPullTabs = () => (
    <Tabs
      value={activeTab}
      onValueChange={(tab) => {
        setActiveTab(tab);
        resetLatestCommit();
      }}
    >
      <TabsList className="tw-w-full">
        <TabsTrigger value="push" onClick={resetLatestCommit} leadingVisual={<ArrowUp />} className="tw-flex-1">
          Push
        </TabsTrigger>
        <TabsTrigger value="pull" onClick={resetLatestCommit} leadingVisual={<ArrowDown />} className="tw-flex-1">
          Pull
        </TabsTrigger>
      </TabsList>
    </Tabs>
  );

  // --- Modal body ---
  const renderModalBody = () => {
    // Push-only (Commit button): no tabs, show push section directly
    if (pushOnly) {
      return <div className="tw-w-full">{renderPushSection()}</div>;
    }

    // Push not allowed: pull-only
    if (!allowPush) {
      if (actionChoiceMode) {
        return <div className="tw-w-full">{renderImportConfirmation()}</div>;
      }
      return <div className="tw-w-full">{renderPullSection()}</div>;
    }

    // Feature branch: push/pull tabs
    if (activeTab === 'pull') {
      if (actionChoiceMode) {
        return <div className="tw-w-full">{renderImportConfirmation()}</div>;
      }
      return <div className="tw-w-full">{renderPullSection()}</div>;
    }
    return <div className="tw-w-full">{renderPushSection()}</div>;
  };

  const renderModalFooter = () => {
    // Push-only mode: always show commit footer
    if (pushOnly) {
      return (
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isPushing} data-cy="cancel-button">
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={handlePush}
            disabled={isPushing || !commitMessage.trim()}
            loading={isPushing}
            data-cy="commit-button"
          >
            Commit changes
          </Button>
        </DialogFooter>
      );
    }

    // Pull tab active, or push not allowed (pull-only)
    if (activeTab === 'pull' || !allowPush) {
      if (actionChoiceMode) {
        return (
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setActionChoiceMode(false);
                setSelectedBranch(currentBranchName);
              }}
              disabled={isPulling}
              data-cy="cancel-button"
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={handleContinue}
              disabled={isPulling}
              loading={isPulling}
              data-cy="continue-button"
            >
              Continue
            </Button>
          </DialogFooter>
        );
      }
      return (
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isPulling} data-cy="cancel-button">
            Cancel
          </Button>
          <Button variant="primary" onClick={handlePull} disabled={isPulling} loading={isPulling} data-cy="pull-button">
            Pull commit
          </Button>
        </DialogFooter>
      );
    }
    // Push tab active
    return (
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={isPushing} data-cy="cancel-button">
          Cancel
        </Button>
        <Button
          variant="primary"
          onClick={handlePush}
          disabled={isPushing || !commitMessage.trim()}
          loading={isPushing}
          data-cy="commit-button"
        >
          Commit changes
        </Button>
      </DialogFooter>
    );
  };

  // Modal title changes based on mode
  const modalTitle = (() => {
    if (actionChoiceMode) {
      return branchExistsLocally ? `Update ${selectedBranch} from git` : `Import ${selectedBranch} from git`;
    }

    if (pushOnly) return 'Push Commit';
    if (!allowPush) return 'Pull Commit';
    // Feature branch: both Push and Pull tabs are shown, so a single generic
    // "Commit" header covers both instead of flipping with the active tab.
    return 'Commit';
  })();

  return (
    <>
      <Dialog
        open={!pullConflictGroups?.length && !multiDraftResources?.length && !uncommittedChangesResources?.length}
        onOpenChange={(open) => !open && onClose()}
      >
        <DialogContent
          showCloseButton={false}
          className="tw-max-w-[430px]"
          onPointerDownOutside={(event) => event.preventDefault()}
          onOpenAutoFocus={(event) => {
            if (commitInputRef.current) {
              event.preventDefault();
              commitInputRef.current.focus();
            }
          }}
        >
          <TooltipProvider>
            <div className="tw-flex tw-flex-col tw-gap-2 tw-border-0 tw-border-b tw-border-solid tw-border-border-weak tw-p-4">
              <div className="tw-flex tw-items-center tw-justify-between">
                <DialogTitle data-cy="modal-title">{modalTitle}</DialogTitle>
                <Button variant="ghost" iconOnly aria-label="Close" onClick={onClose} data-cy="modal-close-button">
                  <X />
                </Button>
              </div>
              {gitSyncUrl && !actionChoiceMode ? (
                <DialogDescription className="tw-flex tw-gap-1 tw-min-w-0 tw-m-0">
                  in <TruncatingText className="tw-min-w-0 tw-underline" text={gitSyncUrl} />
                </DialogDescription>
              ) : (
                <DialogDescription className="tw-sr-only">{modalTitle}</DialogDescription>
              )}
              {allowPush && !pushOnly && !actionChoiceMode && renderPushPullTabs()}
            </div>
            <DialogBody>{renderModalBody()}</DialogBody>
            {renderModalFooter()}
          </TooltipProvider>
        </DialogContent>
      </Dialog>

      <PullConflictModal
        show={!!(pullConflictGroups?.length || multiDraftResources?.length)}
        // The legacy JSX component infers its empty-array defaults as never[].
        conflictGroups={(pullConflictGroups || []) as never[]}
        multiDraftResources={multiDraftResources as never[]}
        context={undefined}
        branchName={undefined}
        onClose={() => {
          setPullConflictGroups(null);
          setMultiDraftResources([]);
        }}
        onResolve={handleResolveConflicts}
      />

      <UncommittedChangesPullModal
        show={!!uncommittedChangesResources?.length}
        resources={uncommittedChangesResources || []}
        branchName={currentBranch?.name}
        onClose={() => setUncommittedChangesResources(null)}
      />
    </>
  );
}

export default WorkspaceGitSyncModal;
