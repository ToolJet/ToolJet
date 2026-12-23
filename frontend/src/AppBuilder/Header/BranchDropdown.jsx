import { useRemoteBranch } from '@/_hooks/use-remote-branch';
import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import cx from 'classnames';
import moment from 'moment';
import { Overlay, Popover } from 'react-bootstrap';
import useStore from '@/AppBuilder/_stores/store';
import SolidIcon from '@/_ui/Icon/SolidIcons';
import '@/_styles/branch-dropdown.scss';
import { toast } from 'react-hot-toast';
import { CreateBranchModal } from './CreateBranchModal';
import { SwitchBranchModal } from './SwitchBranchModal';
import { CreateVersionModal } from './VersionManager';
import { Tooltip } from 'react-tooltip';
import { authenticationService, gitSyncService } from '@/_services';
import { getSubpath } from '@/_helpers/routes';
import OverflowTooltip from '@/_components/OverflowTooltip';
import { AlertTriangle, Tag, Info, ExternalLink } from 'lucide-react';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { workspaceBranchesService } from '@/_services/workspace_branches.service';
import {
  pullRequestAction,
  pullRequestUrl,
  requestTerms,
  resolveDefaultBranchName,
  statusErrorNote,
} from './branchPullRequest';
import { saveVersionAction, useSaveGate } from './branchSaveVersion';

export function BranchDropdown({ appId, organizationId }) {
  const [showDropdown, setShowDropdown] = useState(false);
  const [expandedBranches, setExpandedBranches] = useState(new Set());
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showSwitchModal, setShowSwitchModal] = useState(false);
  const [showSaveVersionModal, setShowSaveVersionModal] = useState(false);
  const [activeTab, setActiveTab] = useState('open'); // 'open' or 'closed'
  const [lastCommit, setLastCommit] = useState(null);
  const [isLoadingCommit, setIsLoadingCommit] = useState(false);
  const [hasFetchedPRs, setHasFetchedPRs] = useState(false); // Track if PRs have been fetched
  const [hasFetchedBranchInfo, setHasFetchedBranchInfo] = useState(false); // Track if branch info has been fetched
  const [isLoadingPRs, setIsLoadingPRs] = useState(false); // Track PR loading state
  // The first branches/PRs fetch (handleRefresh on mount). Until it settles the popover has no
  // branch list, so anything derived from it — the Switch branch button — would pop in late.
  const [hasLoadedBranchData, setHasLoadedBranchData] = useState(false);
  // The branch's pull request and its apps' reviews: Create pull request waits for every committed app's approval.
  const [reviewStatus, setReviewStatus] = useState(null);
  // Whether this branch draft may be saved as a version: Save version waits for its approved review.
  const dropdownRef = useRef(null);
  const buttonRef = useRef(null);
  const popoverRef = useRef(null);

  // Helper function to get relative time
  const getRelativeTime = (dateString) => {
    if (!dateString) return null;
    const date = new Date(dateString);
    const now = new Date();
    const diffMs = now - date;
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

    if (diffDays === 0) return 'Updated today';
    if (diffDays === 1) return 'Updated yesterday';
    if (diffDays < 7) return `Updated ${diffDays} days ago`;
    if (diffDays < 30) return `Updated ${Math.floor(diffDays / 7)} weeks ago`;
    return `Updated ${Math.floor(diffDays / 30)} months ago`;
  };

  // Helper function to format commit date (e.g., "25 Sept, 8:45am")
  const formatCommitDate = (dateString) => {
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

  // Helper function to check if branch is locked (will be used for branch switching UI later)
  const _isBranchLocked = (branch) => {
    return branch.is_merged || branch.isMerged || branch.is_released || branch.isReleased;
  };

  // Helper function to build PR creation URL
  // Handle Create PR action
  const _handleCreatePR = () => {
    if (!canCreatePR && !(reviewStatus?.pullRequest?.status === 'open')) return;
    const prUrl = pullRequestUrl(reviewStatus, orgGit, currentBranchName);
    if (prUrl) {
      window.open(prUrl, '_blank', 'noopener,noreferrer');
      setShowDropdown(false);
    } else {
      toast.error(`Unable to determine repository URL for ${terms.short} creation`);
    }
  };

  // Ensure workspace branch store is initialized (Layout doesn't render in app editor route)
  const workspaceActiveBranch = useWorkspaceBranchesStore((state) => state.currentBranch);
  const isWsBranchStoreInitialized = useWorkspaceBranchesStore((state) => state.isInitialized);
  // The workspace store's configured flag is license-independent and reliable (resolved from the
  // config endpoint), so use it as a fallback when the app-builder flag hasn't resolved.
  const wsGitSyncConfigured = useWorkspaceBranchesStore((state) => state.isGitSyncConfigured);
  const isMultiBranchingEnabled = useWorkspaceBranchesStore((state) => state.isMultiBranchingEnabled);

  // Single-branch mode: open the git configuration page where branching can be enabled.
  const handleEnableBranching = () => {
    const session = authenticationService.currentSessionValue;
    const org = session?.current_organization_slug || session?.current_organization_id;
    const subpath = getSubpath() || '';
    setShowDropdown(false);
    window.open(`${subpath}/${org}/workspace-settings/configure-git`, '_blank', 'noopener,noreferrer');
  };

  useEffect(() => {
    if (!isWsBranchStoreInitialized && organizationId) {
      useWorkspaceBranchesStore.getState().actions.initialize(organizationId);
    }
  }, [isWsBranchStoreInitialized, organizationId]);

  // Zustand state
  const {
    currentBranch,
    allBranches,
    pullRequests,
    branchingEnabled,
    fetchBranches,
    fetchPullRequests,
    fetchDevelopmentVersions,
    switchBranch,
    switchToDefaultBranch,
    setCurrentBranch,
    createBranch,
    orgGit,
    selectedVersion,
    developmentVersions,
    isGitSyncConfigured,
  } = useStore((state) => ({
    currentBranch: state.currentBranch,
    allBranches: state.allBranches,
    pullRequests: state.pullRequests,
    branchingEnabled: state.branchingEnabled,
    fetchBranches: state.fetchBranches,
    fetchPullRequests: state.fetchPullRequests,
    fetchDevelopmentVersions: state.fetchDevelopmentVersions,
    switchBranch: state.switchBranch,
    switchToDefaultBranch: state.switchToDefaultBranch,
    setCurrentBranch: state.setCurrentBranch,
    createBranch: state.createBranch,
    orgGit: state.orgGit,
    selectedVersion: state.selectedVersion,
    developmentVersions: state.developmentVersions,
    isGitSyncConfigured: state.isGitSyncConfigured,
  }));

  const darkMode = localStorage.getItem('darkMode') === 'true' || false;

  // Git data (branches + PRs) still in flight. Mirrors the mount effect's condition — a
  // workspace that never fetches (single-branch, or no app/org yet) is never "loading", so the
  // popover can't get stuck on a spinner. Drives the same loading treatment on the default
  // branch and on a feature branch.
  const isBranchDataLoading =
    Boolean(branchingEnabled && appId && organizationId) && (isLoadingPRs || !hasLoadedBranchData);

  // Handle click outside to close dropdown
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setShowDropdown(false);
        event.stopPropagation();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const activeBranchId = workspaceActiveBranch?.id;
  const activeBranchIsDefault = !!(workspaceActiveBranch?.is_default || workspaceActiveBranch?.isDefault);
  // Bumped by the status warning's Try again, to read the branch's review status anew.
  const [reviewStatusReads, setReviewStatusReads] = useState(0);
  const [retryingStatus, setRetryingStatus] = useState(false);
  const retryReviewStatus = () => {
    setRetryingStatus(true);
    workspaceBranchesService
      .retryReviewStatus(activeBranchId)
      .then(() => setReviewStatusReads((count) => count + 1))
      .catch(() => toast.error("ToolJet's approval status could not be posted again"))
      .finally(() => setRetryingStatus(false));
  };
  useEffect(() => {
    if (!showDropdown || !isMultiBranchingEnabled || !activeBranchId || activeBranchIsDefault) return;
    let cancelled = false;
    setReviewStatus(null);
    workspaceBranchesService
      .getBranchReviewStatus(activeBranchId)
      .then((status) => !cancelled && setReviewStatus(status))
      .catch(() => !cancelled && setReviewStatus(null));
    return () => {
      cancelled = true;
    };
  }, [showDropdown, isMultiBranchingEnabled, activeBranchId, activeBranchIsDefault, reviewStatusReads]);
  const prAction = pullRequestAction(reviewStatus, orgGit);
  const terms = requestTerms(orgGit);

  const draftId = selectedVersion?.id;
  const saveGate = useSaveGate(appId, draftId, showDropdown && isMultiBranchingEnabled && !activeBranchIsDefault);
  const saveAction = saveVersionAction(saveGate);

  // Reset commit state when dropdown closes
  useEffect(() => {
    if (!showDropdown) {
      setLastCommit(null);
      setIsLoadingCommit(false);
      setHasFetchedPRs(false); // Reset PR fetch state when dropdown closes
      setHasFetchedBranchInfo(false); // Reset branch info fetch state when dropdown closes
    }
  }, [showDropdown]);

  // Fetch branches and PRs on mount and when branchingEnabled changes
  useEffect(() => {
    if (branchingEnabled && appId && organizationId) {
      handleRefresh();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchingEnabled, appId, organizationId]);

  // Auto-switch to the correct branch version on initial load.
  // Uses branchId from the current version to find the matching branch-type version.
  // switchBranch() handles everything: version, environment, editability, banner, push/pull.
  const initialBranchSwitchDone = useRef(false);
  useEffect(() => {
    if (initialBranchSwitchDone.current) return;
    if (!branchingEnabled || !appId) return;
    // Before the workspace store initializes it has no branches: switchBranch would no-op on it,
    // this effect would spend its one shot, and initialize() would then seed the header from the
    // tab's previous branch instead of the one the version belongs to.
    if (!isWsBranchStoreInitialized) return;
    if (!developmentVersions?.length) return;

    const isBranchTypeVersionForSwitch =
      selectedVersion?.versionType === 'branch' || selectedVersion?.version_type === 'branch';

    // Already on a branch version — no version switch needed, but sync workspace branch context
    // so the header shows the correct branch name and the URL branch param is up to date.
    if (isBranchTypeVersionForSwitch) {
      const versionBranchId = selectedVersion?.branchId || selectedVersion?.branch_id;
      // allBranches from gitSyncService.getAllBranches has no workspace branch UUID field,
      // so we compare workspaceActiveBranch.id against versionBranchId directly.
      if (versionBranchId && workspaceActiveBranch?.id !== versionBranchId) {
        initialBranchSwitchDone.current = true;
        useWorkspaceBranchesStore.getState().actions.switchBranch(versionBranchId);
      }
      return;
    }

    const defaultBranch = resolveDefaultBranchName(orgGit);
    const currentVersionBranchId = selectedVersion?.branchId || selectedVersion?.branch_id;

    // Get all branch-type versions
    const branchVersions = developmentVersions.filter((v) => v.versionType === 'branch' || v.version_type === 'branch');

    if (branchVersions.length === 0) return;

    // Determine target branch name:
    // 1. If current version has branchId, find the branch version with same branchId
    // 2. Fallback: use workspace store's active branch
    // 3. Fallback: if exactly one branch version exists, use it
    let targetBranchName = null;

    if (currentVersionBranchId) {
      const matchByBranchId = branchVersions.find((v) => (v.branchId || v.branch_id) === currentVersionBranchId);
      if (matchByBranchId) {
        targetBranchName = matchByBranchId.name;
      }
    }

    if (!targetBranchName && workspaceActiveBranch?.name && workspaceActiveBranch.name !== defaultBranch) {
      const matchByWs = branchVersions.find((v) => v.name === workspaceActiveBranch.name);
      if (matchByWs) {
        targetBranchName = matchByWs.name;
      }
    }

    // Only fall back to the single branch version when the workspace active branch is
    // a feature branch (non-default). On the default/main workspace branch the user is
    // intentionally on the canonical version — do not auto-switch.
    const isOnDefaultWorkspaceBranch =
      !workspaceActiveBranch || workspaceActiveBranch.is_default || workspaceActiveBranch.isDefault;
    if (!targetBranchName && branchVersions.length === 1 && !isOnDefaultWorkspaceBranch) {
      const singleVersion = branchVersions[0];
      const singleVersionBranchId = singleVersion.branchId || singleVersion.branch_id;
      // Guard: only auto-switch when the sole branch version actually belongs to the
      // current workspace branch. After SeedPushModulesBranch migration, legacy modules
      // have exactly one BRANCH-type version named 'push-modules' — without this check
      // every feature branch would incorrectly switch to push-modules on load.
      const matchesCurrentWsBranch =
        (singleVersionBranchId && workspaceActiveBranch?.id && singleVersionBranchId === workspaceActiveBranch.id) ||
        singleVersion.name === workspaceActiveBranch?.name;
      if (matchesCurrentWsBranch) {
        targetBranchName = singleVersion.name;
      }
    }

    if (!targetBranchName || targetBranchName === defaultBranch) {
      return;
    }

    initialBranchSwitchDone.current = true;
    switchBranch(appId, targetBranchName).catch((err) => console.error('Branch switch failed:', err?.message || err));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    branchingEnabled,
    appId,
    isWsBranchStoreInitialized,
    workspaceActiveBranch,
    developmentVersions,
    selectedVersion,
    orgGit,
    allBranches,
  ]);

  // Manual fetch last commit function
  const fetchLastCommit = async () => {
    const currentBranchName = workspaceActiveBranch?.name || selectedVersion?.name || currentBranch?.name;
    const defaultBranchName = resolveDefaultBranchName(orgGit);
    const isOnDefaultBranch = currentBranchName === defaultBranchName;

    // Only fetch commit if on non-default branch
    if (!isOnDefaultBranch && currentBranchName && appId && organizationId) {
      setIsLoadingCommit(true);
      try {
        const data = await gitSyncService.checkForUpdates(appId, currentBranchName);
        const latestCommit = data?.meta_data?.latest_commit?.[0];

        if (latestCommit) {
          setLastCommit({
            message: latestCommit.message || latestCommit.commitMessage,
            author: latestCommit.author || latestCommit.author_name,
            date: latestCommit.date || latestCommit.committed_date,
          });
          toast.success('Branch info fetched successfully');
        } else {
          setLastCommit(null);
          toast.info('No commits found for this branch');
        }
        setIsLoadingCommit(false);
        setHasFetchedBranchInfo(true); // Mark branch info as fetched
      } catch (error) {
        console.error('Error fetching last commit:', error);
        setLastCommit(null);
        setIsLoadingCommit(false);
        setHasFetchedBranchInfo(true); // Mark as fetched even on error to hide button
        // toast.error('Failed to fetch branch info');
      }
    } else {
      setLastCommit(null);
      setIsLoadingCommit(false);
    }
  };

  const handleRefresh = async () => {
    if (!appId || !organizationId) return;

    setIsLoadingPRs(true);
    try {
      await Promise.all([
        fetchBranches(appId, organizationId),
        fetchPullRequests(appId, organizationId),
        fetchDevelopmentVersions(appId), // Fetch development versions for branch switching
      ]);
      setHasFetchedPRs(true); // Mark PRs as fetched
    } catch (error) {
      console.error('Error refreshing branches/PRs:', error);
      toast.error('Failed to refresh branches');
    } finally {
      setIsLoadingPRs(false);
      setHasLoadedBranchData(true);
    }
  };

  const _handleBranchClick = async (branch) => {
    if (branch.name === currentBranch?.name) {
      setShowDropdown(false);
      return;
    }

    try {
      // Check if this is the default branch (main/master/etc from config)
      const defaultBranchName = resolveDefaultBranchName(orgGit);
      const isDefaultBranch = branch.name === defaultBranchName;

      if (isDefaultBranch) {
        // Switch to default branch (finds active draft or latest version)
        const result = await switchToDefaultBranch(appId, branch.name);
        if (result.success) {
          setCurrentBranch(branch);
          if (result.isDraft) {
            toast.success(`Switched to ${branch.name} - Working on draft version`);
          } else {
            toast.success(`Switched to ${branch.name}`);
          }
          setShowDropdown(false);
        } else {
          toast.error(`Failed to switch to default branch: ${result.error}`);
        }
      } else {
        // Switch to feature branch
        const result = await switchBranch(appId, branch.name);
        if (result.success) {
          setCurrentBranch(branch);
          setShowDropdown(false);
        } else {
          toast.error(`Failed to switch branch: ${result.error}`);
        }
      }
    } catch (error) {
      console.error('Error switching branch:', error);
      toast.error(error.message || 'Failed to switch branch');
    }
  };

  const _toggleBranchExpand = (branchName) => {
    const newExpanded = new Set(expandedBranches);
    if (newExpanded.has(branchName)) {
      newExpanded.delete(branchName);
    } else {
      newExpanded.add(branchName);
    }
    setExpandedBranches(newExpanded);
  };

  const _getPRForBranch = (branchName) => {
    return pullRequests.find((pr) => pr.source_branch === branchName || pr.sourceBranch === branchName);
  };

  // Check if current branch is the default branch
  const defaultBranchName = resolveDefaultBranchName(orgGit);
  // Branch-type versions have UUID names (intentional) — never use them as branch display name.
  // Use workspace branch name first, then AppBuilder currentBranch, then version name only for non-branch versions.
  const isBranchTypeVersion = selectedVersion?.versionType === 'branch' || selectedVersion?.version_type === 'branch';
  const currentBranchName =
    workspaceActiveBranch?.name || currentBranch?.name || (isBranchTypeVersion ? undefined : selectedVersion?.name);

  // Determine if on default branch:
  // For platform git sync: use workspace branch context (all versions have versionType='version')
  // For per-app branching: fall back to versionType check
  const isOnDefaultBranch = workspaceActiveBranch
    ? workspaceActiveBranch.is_default ||
      workspaceActiveBranch.isDefault ||
      workspaceActiveBranch.name === defaultBranchName
    : selectedVersion?.versionType === 'version' || selectedVersion?.versionType !== 'branch';

  const canCreateWorkspacePR = useRemoteBranch(
    showDropdown && branchingEnabled && !isOnDefaultBranch,
    currentBranchName
  );
  const canCreatePR = branchingEnabled
    ? canCreateWorkspacePR
    : allBranches.some((branch) => branch.name === currentBranchName);

  // Display name: use workspace branch name if available, otherwise derive from version/branch state
  const displayBranchName = workspaceActiveBranch?.name || (isOnDefaultBranch ? defaultBranchName : currentBranchName);

  // For platform git sync: the UUID-named branch-type version (currentBranch) has no created_by,
  // but the matching human-readable git branch entry in allBranches does.
  // Prefer the workspaceActiveBranch name lookup to get the enriched entry with author/time.
  const activeBranchInfo =
    (workspaceActiveBranch?.name && allBranches.find((b) => b.name === workspaceActiveBranch.name)) || currentBranch;

  // Created time for the single-branch (default branch) header — best-effort across shapes.
  const branchCreatedAt =
    workspaceActiveBranch?.createdAt ||
    workspaceActiveBranch?.created_at ||
    activeBranchInfo?.created_at ||
    activeBranchInfo?.createdAt;

  // Filter PRs based on active tab
  // Check both 'state' and 'status' fields to support different API responses
  const openPRs = pullRequests.filter(
    (pr) => pr.state?.toLowerCase() === 'open' || pr.status?.toLowerCase() === 'open'
  );
  const closedPRs = pullRequests.filter(
    (pr) =>
      pr.state?.toLowerCase() === 'closed' ||
      pr.status?.toLowerCase() === 'closed' ||
      (pr.state?.toLowerCase() !== 'open' && pr.status?.toLowerCase() !== 'open')
  );
  const displayPRs = activeTab === 'open' ? openPRs : closedPRs;

  // Format PR date
  const formatPRDate = (dateString) => {
    if (!dateString) return '';
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  };

  // Show whenever git sync is configured — including single-branch mode (branchingEnabled=false),
  // where the selector still displays the default branch (branch create/switch are disabled below).
  // Fall back to the workspace store's configured flag so the selector still renders when the
  // app-builder flag is license-gated/unresolved (e.g. expired license).
  if (!isGitSyncConfigured && !wsGitSyncConfigured) {
    return null;
  }

  const renderPopover = (overlayProps) => (
    <Popover
      id="branch-dropdown-popover"
      className={cx('branch-dropdown-popover', { 'dark-theme theme-dark': darkMode })}
      ref={popoverRef}
      {...overlayProps}
      style={{
        ...overlayProps?.style,
        minWidth: '320px',
        borderRadius: '8px',
        border: '1px solid var(--border-weak)',
        boxShadow: '0px 0px 1px rgba(48, 50, 51, 0.05), 0px 1px 1px rgba(48, 50, 51, 0.1)',
        padding: 0,
      }}
    >
      <Popover.Body style={{ padding: 0 }}>
        <div className={`${darkMode ? 'theme-dark' : ''}`} data-cy="branch-dropdown-popover">
          {!isMultiBranchingEnabled ? (
            <>
              {/* Single-branch mode: branch header + "Enable branching" info & CTA only.
                  No PRs and no create/switch-branch actions (mirrors the dashboard dropdown). */}
              <div className="branch-dropdown-current-branch">
                <div className="branch-icon-container-feature">
                  <SolidIcon name="gitbranch" width="16" fill="var(--indigo9)" />
                </div>
                <div className="branch-info">
                  <div className="branch-name-title">{displayBranchName || 'main'}</div>
                  <div className="branch-metadata-feature">
                    <span className="metadata-text">Created by default</span>
                    {branchCreatedAt && (
                      <>
                        <span>•</span>
                        <span className="metadata-text">{moment(branchCreatedAt).fromNow()}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>
              <div
                className="enable-branching-section"
                style={{ padding: '16px', display: 'flex', gap: '8px', alignItems: 'flex-start' }}
              >
                <Info width={18} height={18} style={{ flexShrink: 0, color: 'var(--indigo9)', marginTop: '1px' }} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <div style={{ fontSize: '13px', fontWeight: 500, color: 'var(--slate12)', lineHeight: '18px' }}>
                      Enable branching
                    </div>
                    <div style={{ fontSize: '12px', fontWeight: 400, color: 'var(--slate11)', lineHeight: '18px' }}>
                      Isolate your development work from other changes being made by your team
                    </div>
                  </div>
                  <button
                    onClick={handleEnableBranching}
                    data-cy="enable-branching-btn"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      alignSelf: 'flex-start',
                      padding: '5px 10px',
                      background: 'var(--slate1)',
                      border: '1px solid var(--slate5)',
                      borderRadius: '6px',
                      fontSize: '12px',
                      fontWeight: 500,
                      color: 'var(--slate12)',
                      cursor: 'pointer',
                    }}
                  >
                    <span>Enable branching</span>
                    <ExternalLink width={14} height={14} />
                  </button>
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Current Branch Header */}
              <div className={`branch-dropdown-current-branch ${!isOnDefaultBranch ? 'with-border' : ''}`}>
                {isOnDefaultBranch ? (
                  <>
                    <div className="branch-icon-container">
                      <SolidIcon name="lockclosed" width="16" fill="var(--indigo9)" />
                    </div>
                    <div className="branch-info">
                      <div className="branch-name-title">{displayBranchName || 'No branch selected'}</div>
                      <div className="branch-metadata">
                        <span className="metadata-text">Default branch</span>
                        {(currentBranch?.updatedAt || currentBranch?.updated_at) && (
                          <>
                            <span>•</span>
                            <span className="metadata-text">
                              {getRelativeTime(currentBranch.updatedAt || currentBranch.updated_at)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="branch-icon-container-feature">
                      <SolidIcon name="gitbranch" width="16" fill="var(--indigo9)" />
                    </div>
                    <div className="branch-info">
                      <div className="branch-name-title">{displayBranchName || 'No branch selected'}</div>
                      <div className="branch-metadata-feature">
                        <span className="metadata-text">
                          Created by {activeBranchInfo?.created_by || activeBranchInfo?.author || 'Unknown'}
                        </span>
                        <span>•</span>
                        <span className="metadata-text">
                          {getRelativeTime(
                            activeBranchInfo?.created_at ||
                              activeBranchInfo?.updated_at ||
                              selectedVersion?.createdAt ||
                              selectedVersion?.created_at
                          )}
                        </span>
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Main Content Area */}
              {isOnDefaultBranch ? (
                <>
                  {/* Fetch PRs Button - Shown at top for default branch, hides after fetching */}
                  {!hasFetchedPRs && (
                    <div className="fetch-prs-section">
                      <button
                        className={`fetch-prs-btn ${isBranchDataLoading ? 'loading' : ''}`}
                        onClick={handleRefresh}
                        disabled={isBranchDataLoading}
                        data-cy="fetch-prs-btn"
                      >
                        {isBranchDataLoading ? (
                          <>
                            <div className="spinner-small"></div>
                            <span>Loading...</span>
                          </>
                        ) : (
                          <>
                            <SolidIcon name="refresh" width="14" />
                            <span>Fetch PRs</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {/* PR Tabs and List - Only shown after fetching */}
                  {hasFetchedPRs && (
                    <>
                      {/* PR Tabs */}
                      <div className="pr-tabs">
                        <button
                          className={`pr-tab ${activeTab === 'open' ? 'active' : ''}`}
                          onClick={() => setActiveTab('open')}
                        >
                          Open PR
                        </button>
                        <button
                          className={`pr-tab ${activeTab === 'closed' ? 'active' : ''}`}
                          onClick={() => setActiveTab('closed')}
                        >
                          Closed PR
                        </button>
                      </div>

                      {/* PR List */}
                      <div className="pr-list-container">
                        {displayPRs.length === 0 ? (
                          <div className="empty-pr-state-box">
                            <AlertTriangle width="18" height="18" />
                            <div className="empty-pr-content">
                              <div className="empty-pr-title">
                                {activeTab === 'open'
                                  ? `There are no open ${terms.short}s`
                                  : `There are no closed ${terms.short}s`}
                              </div>
                              <div className="empty-pr-description">
                                {activeTab === 'open'
                                  ? `Create a ${terms.noun} to contribute your changes`
                                  : `Merge a ${terms.noun} to contribute your changes`}
                              </div>
                            </div>
                          </div>
                        ) : (
                          displayPRs.map((pr) => (
                            <div key={pr.id} className="pr-item" data-cy={`pr-item-${pr.id}`}>
                              <div className="pr-icon">
                                <SolidIcon name="gitmerge" width="20" fill="var(--slate11)" />
                              </div>
                              <div className="pr-content">
                                <OverflowTooltip
                                  className="pr-title"
                                  childrenClassName="pr-title"
                                  placement="top"
                                  whiteSpace="nowrap"
                                >
                                  {pr.title || 'Untitled PR'}
                                </OverflowTooltip>
                                <div className="pr-metadata">
                                  from {pr.source_branch || pr.sourceBranch} |{' '}
                                  {formatPRDate(pr.created_at || pr.createdAt)}
                                </div>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </>
                  )}
                </>
              ) : (
                <>
                  {/* Git data still loading — mirrors the default branch, which shows its own
                      loading state on the Fetch PRs button while the same fetch is in flight. */}
                  {isBranchDataLoading && (
                    <div className="loading-commit-state" data-cy="branch-info-loading">
                      <div className="spinner"></div>
                      <span>Loading branch info...</span>
                    </div>
                  )}

                  {/* Fetch Branch Info Button - Only show when not fetched yet */}
                  {!isBranchDataLoading && !hasFetchedBranchInfo && (
                    <div className="fetch-branch-info-section">
                      <button
                        className="fetch-branch-info-btn"
                        onClick={fetchLastCommit}
                        disabled={isLoadingCommit}
                        data-cy="fetch-branch-info-btn"
                      >
                        <SolidIcon name="refresh" width="14" />
                        <span>{isLoadingCommit ? 'Fetching...' : 'Fetch branch info'}</span>
                      </button>
                    </div>
                  )}

                  {/* Latest Commit Section & Empty State - Only show after fetching */}
                  {!isBranchDataLoading && hasFetchedBranchInfo && (
                    <>
                      {/* Latest Commit Section - for non-default branches with commits */}
                      {lastCommit && !isLoadingCommit && (
                        <div className="latest-commit-section">
                          {/* <div className="latest-commit-header">
                        <span className="section-label">LATEST COMMIT</span>
                      </div> */}
                          <div className="commit-info">
                            <div className="commit-icon">
                              <SolidIcon name="commit" width="20" />
                            </div>
                            <div className="commit-content">
                              <div className="commit-title">{lastCommit.message || 'No message'}</div>
                              <div className="commit-metadata">
                                By {lastCommit.author || 'Unknown'} | {formatCommitDate(lastCommit.date)}
                              </div>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Empty state - no commits yet */}
                      {!lastCommit && !isLoadingCommit && (
                        <div className="no-commits-empty-state">
                          <AlertTriangle width="18" height="18" />
                          <div className="empty-state-content">
                            <div className="empty-state-title">There are no commits yet</div>
                            <div className="empty-state-description">
                              Commit your changes to create a {terms.noun} to contribute them
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Loading state for commit */}
                      {isLoadingCommit && (
                        <div className="loading-commit-state">
                          <div className="spinner"></div>
                          <span>Loading commit info...</span>
                        </div>
                      )}
                    </>
                  )}
                </>
              )}

              {/* Footer actions */}
              <div className="branch-dropdown-footer">
                {/* Default branch footer: Create branch + Switch branch */}
                {isOnDefaultBranch ? (
                  <>
                    <button
                      className="create-branch-btn"
                      onClick={() => {
                        setShowDropdown(false);
                        setShowCreateModal(true);
                      }}
                      disabled={!branchingEnabled}
                      title={!branchingEnabled ? 'Single-branch mode: branching is disabled' : undefined}
                      data-cy="create-branch-btn"
                    >
                      <SolidIcon name="plus" width="14" fill="var(--indigo9)" />
                      <span>Create new branch</span>
                    </button>
                    {(allBranches.length > 0 || isBranchDataLoading) && (
                      <button
                        className="switch-branch-btn"
                        onClick={() => {
                          setShowDropdown(false);
                          setShowSwitchModal(true);
                        }}
                        disabled={!branchingEnabled || isBranchDataLoading}
                        title={!branchingEnabled ? 'Single-branch mode: branching is disabled' : undefined}
                        data-cy="switch-branch-btn"
                      >
                        <SolidIcon name="refresh" width="14" />
                        <span>Switch branch</span>
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    {/* Feature branch footer: Create PR + Switch branch */}
                    {/* Always show Create PR button when on sub-branch */}
                    {(canCreatePR || !!prAction.url) && (
                      <button className="create-pr-btn" onClick={_handleCreatePR} data-cy="create-pr-btn">
                        <SolidIcon name="gitmerge" width="14" fill="var(--indigo9)" />
                        <span>{prAction.label}</span>
                      </button>
                    )}
                    {statusErrorNote(reviewStatus, orgGit) && (
                      <div
                        role="alert"
                        className="tw-flex tw-flex-col tw-items-start tw-gap-1.5 tw-mx-2 tw-mb-2 tw-px-2 tw-py-1.5 tw-rounded-md tw-bg-background-warning-weak"
                        data-cy="branch-status-error"
                      >
                        <p className="tw-m-0 tw-font-body-small tw-text-text-default">
                          {statusErrorNote(reviewStatus, orgGit)}
                        </p>
                        <button
                          type="button"
                          className="tw-font-title-small tw-text-text-accent tw-bg-transparent tw-border-0 tw-p-0"
                          onClick={retryReviewStatus}
                          disabled={retryingStatus}
                          data-cy="branch-status-retry"
                        >
                          {retryingStatus ? 'Trying…' : 'Try again'}
                        </button>
                      </div>
                    )}
                    <div className="branch-dropdown-split-row">
                      {/* The reason shows on the wrapper: a disabled button gets no hover events in every browser. */}
                      <span
                        className="branch-action-anchor save-version-anchor"
                        data-tooltip-id={saveAction.reason ? 'branch-dropdown-tooltip' : undefined}
                        data-tooltip-content={saveAction.reason ?? undefined}
                      >
                        <button
                          className="save-version-btn"
                          onClick={() => {
                            setShowDropdown(false);
                            setShowSaveVersionModal(true);
                          }}
                          disabled={saveAction.disabled}
                          data-cy="save-version-btn"
                        >
                          <Tag size="14" />
                          <span>Save version</span>
                        </button>
                      </span>
                      {(allBranches.length > 0 || isBranchDataLoading) && (
                        <>
                          <div className="branch-dropdown-split-divider" />
                          <button
                            className="switch-branch-btn split"
                            onClick={() => {
                              setShowDropdown(false);
                              setShowSwitchModal(true);
                            }}
                            disabled={isBranchDataLoading}
                            data-cy="switch-branch-btn"
                          >
                            <SolidIcon name="refresh" width="14" />
                            <span>Switch branch</span>
                          </button>
                        </>
                      )}
                    </div>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </Popover.Body>
    </Popover>
  );

  return (
    <>
      <div
        className={cx('branch-dropdown-container', {
          selected: showDropdown,
          'dark-theme': darkMode,
          // Single-branch: flat/label-like at rest, normal bordered button on hover/open.
          'single-branch': !isMultiBranchingEnabled,
        })}
        ref={buttonRef}
        data-cy="branch-dropdown-container"
      >
        <button
          className="branch-dropdown-button"
          onClick={() => setShowDropdown(!showDropdown)}
          data-cy="branch-dropdown-header"
        >
          <SolidIcon name="gitbranch" width="16" fill="var(--slate12)" />
          <span className="branch-name" data-cy="current-branch-name">
            {displayBranchName || 'Select branch'}
          </span>
        </button>
      </div>

      <Overlay
        show={showDropdown}
        target={buttonRef.current}
        placement="bottom-end"
        rootClose
        onHide={() => setShowDropdown(false)}
        popperConfig={{
          modifiers: [
            {
              name: 'preventOverflow',
              options: {
                boundary: 'viewport',
                padding: 8,
              },
            },
            {
              name: 'flip',
              options: {
                fallbackPlacements: ['bottom-start', 'top-end', 'top-start'],
              },
            },
            {
              name: 'offset',
              options: {
                offset: [0, 4],
              },
            },
          ],
        }}
      >
        {({ placement: _placement, arrowProps: _arrowProps, show: _show, popper: _popper, ...props }) => (
          <div
            style={{
              position: 'absolute',
              zIndex: 1050,
            }}
          >
            {renderPopover(props)}
          </div>
        )}
      </Overlay>

      {/* Create Branch Modal */}
      {showCreateModal && (
        <CreateBranchModal
          appId={appId}
          organizationId={organizationId}
          onClose={() => setShowCreateModal(false)}
          onSuccess={(newBranch) => {
            // Optionally switch to the new branch after creation
            if (newBranch) {
              setCurrentBranch(newBranch);
            }
          }}
        />
      )}

      {/* Switch Branch Modal */}
      {showSwitchModal && (
        <SwitchBranchModal
          show={showSwitchModal}
          onClose={() => setShowSwitchModal(false)}
          appId={appId}
          organizationId={organizationId}
        />
      )}

      {/* Save Version Modal — same modal/logic used to save a version on the default branch.
          Saving from a feature branch only makes the version visible on the default branch's
          version dropdown, so the success message calls that out explicitly. */}
      <CreateVersionModal
        showCreateAppVersion={showSaveVersionModal}
        setShowCreateAppVersion={setShowSaveVersionModal}
        getSuccessMessage={(versionName) =>
          `Version ${versionName} saved successfully! Switch to ${defaultBranchName} branch to view it`
        }
      />

      {/* Tooltip for PR details and the footer buttons' reasons. Rendered in <body>, like the dropdown's popover, so it
          stacks above it rather than inside the header. */}
      {createPortal(
        <Tooltip
          id="branch-dropdown-tooltip"
          className="branch-pr-tooltip"
          style={{
            backgroundColor: 'var(--slate12)',
            color: 'var(--slate1)',
            padding: '8px 12px',
            borderRadius: '6px',
            fontSize: '12px',
            maxWidth: '300px',
            whiteSpace: 'pre-line',
            zIndex: 10000,
          }}
        />,
        document.body
      )}
    </>
  );
}
