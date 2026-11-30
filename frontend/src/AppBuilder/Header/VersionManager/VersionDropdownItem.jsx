import React, { useRef, useState, useEffect, useMemo } from 'react';
import cx from 'classnames';
import { OverlayTrigger, Popover, Tooltip } from 'react-bootstrap';
import SolidIcon from '@/_ui/Icon/SolidIcons';
import {
  PromoteVersionButton,
  ReleaseVersionButton,
} from '@/modules/common/components/BasePromoteReleaseButton/components';
import useStore from '@/AppBuilder/_stores/store';
import { useVersionManagerStore } from '@/_stores/versionManagerStore';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { useGitSyncConfig } from '@/AppBuilder/_hooks/useGitSyncConfig';
import { normalizePin } from '@/AppBuilder/Widgets/libraryComponentRevision';
import { ToolTip } from '@/_components/ToolTip';
import { Button } from '@/components/ui/Button/Button';
import { IconArrowBarToDown } from '@tabler/icons-react';
import { useModuleContext } from '@/AppBuilder/_contexts/ModuleContext';
import { useCodeMode } from '@/AppBuilder/_helpers/codeModeHooks';
import { useVersionActionRequest } from '@/AppBuilder/_utils/versionActions';
import { saveVersionAction, useSaveGate } from '@/AppBuilder/Header/branchSaveVersion';

const VersionDropdownItem = ({
  version,
  isSelected,
  isViewingCurrentEnvironment = true, // Default to true for backward compatibility
  onSelect,
  onRelease,
  onDelete,
  onEdit,
  onCreateVersion,
  currentEnvironment,
  environments = [],
  showActions = true,
  darkMode = false,
  openMenuVersionId,
  setOpenMenuVersionId,
  gitStatus,
  onPull,
  isPulling = false,
  appId,
}) => {
  const releasedVersionId = useStore((state) => state.releasedVersionId);
  const versions = useVersionManagerStore((state) => state.versions);
  const developmentVersions = useStore((state) => state.developmentVersions);
  const featureAccess = useStore((state) => state.license.featureAccess);
  const isEditorReadOnly = useStore((state) => state.isEditorReadOnly);
  const { appType } = useModuleContext();
  const { isGitSyncEnabled, defaultBranch } = useGitSyncConfig();
  const customComponentLibraries = useStore((state) => state.globalSettings?.customComponentLibraries);

  const isDraft = version.status === 'DRAFT';
  const isPublished = version.status === 'PUBLISHED';
  // Unsynced apps (never pushed to git) behave like a non-git workspace — show the real
  // version name instead of the default-branch label. isSynced propagates from the source
  // version at creation time (see `createVersion` in versions/util.service.ts).
  const isGitSyncDraft = isDraft && isGitSyncEnabled && version.isSynced !== false;
  // True when any default-branch version has been pushed to git. Feature-branch
  // versions have isSynced=false by default, so scoping to versionType='version'
  // avoids false negatives on apps that only have branch versions locally.
  const isAppSyncedToGit = developmentVersions?.some(
    (v) =>
      (v.isSynced === true || v.is_synced === true) && (v.versionType === 'version' || v.version_type === 'version')
  );
  const displayName = isGitSyncDraft ? defaultBranch : version.name;
  const effectiveDescription = isGitSyncDraft
    ? `Latest commit to ${defaultBranch} will appear here`
    : version.description;
  // A version is released when it matches the releasedVersionId
  const isReleased = version.id === releasedVersionId;
  const isEditDisabled = appType === 'module' && !isDraft;

  // Get parent version name - search in both current environment versions and development versions
  // This ensures we can find the parent even if it's in a different environment
  const parentVersion = version.parentVersionId
    ? versions.find((v) => v.id === version.parentVersionId) ||
      developmentVersions.find((v) => v.id === version.parentVersionId)
    : null;
  const createdFromVersionName = parentVersion?.name || version.createdFromVersion;

  // Versions saved from a feature branch (see createPublishedVersionFromBranchDraft in
  // versions/util.service.ts) have a BRANCH-type parent whose own `name` is a random
  // UUID, not a human name — the real branch name lives on WorkspaceBranch. Surface
  // that as a tag instead of the generic "created from <uuid>" line.
  const parentIsBranchVersion = parentVersion?.versionType === 'branch' || parentVersion?.version_type === 'branch';
  const workspaceBranches = useWorkspaceBranchesStore((state) => state.branches);
  const sourceBranchId = parentVersion?.branchId || parentVersion?.branch_id;
  const sourceBranchName = parentIsBranchVersion
    ? (workspaceBranches.find((b) => b.id === sourceBranchId)?.name ?? 'feature-branch')
    : null;

  const metadataRef = useRef(null);
  const [showMetadataTooltip, setShowMetadataTooltip] = useState(false);
  const [isHoveringActionButtons, setIsHoveringActionButtons] = useState(false);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const [isHoveringItem, setIsHoveringItem] = useState(false);

  // Close menu when scrolling
  useEffect(() => {
    if (openMenuVersionId === version.id) {
      const handleScroll = () => {
        setOpenMenuVersionId?.(null);
      };

      // Find the scrollable versions list container
      const scrollContainer = document.querySelector('.versions-list');
      if (scrollContainer) {
        scrollContainer.addEventListener('scroll', handleScroll);
        return () => scrollContainer.removeEventListener('scroll', handleScroll);
      }
    }
  }, [openMenuVersionId, version.id, setOpenMenuVersionId]);

  // Check if metadata text is overflowing
  useEffect(() => {
    const checkOverflow = () => {
      if (metadataRef.current) {
        const isOverflowing = metadataRef.current.scrollWidth > metadataRef.current.clientWidth;
        setShowMetadataTooltip(isOverflowing);
      }
    };

    checkOverflow();
    window.addEventListener('resize', checkOverflow);
    return () => window.removeEventListener('resize', checkOverflow);
  }, [version.description, createdFromVersionName]);

  // Determine if we should show promote button based on environment logic
  const currentEnvData = environments.find((env) => env.id === currentEnvironment?.id);
  const currentPriority = currentEnvData?.priority || 1;
  const isInProduction = currentPriority === 3; // Production has priority 3

  const isVersionInCurrentEnv = version.currentEnvironmentId === currentEnvironment?.id;
  const shouldShowActionButtons = isViewingCurrentEnvironment && isSelected && isVersionInCurrentEnv;

  // In CE edition: show Release button for PUBLISHED versions that are not yet released
  // In EE edition: show Promote button for non-released versions in non-production environments
  const canPromote =
    shouldShowActionButtons && featureAccess?.multiEnvironment && !isDraft && !isReleased && !isInProduction;
  const canRelease =
    shouldShowActionButtons &&
    !isDraft &&
    !isReleased &&
    (featureAccess?.multiEnvironment ? isInProduction : isPublished);
  const canCreateVersion = isDraft; // Show create version button for drafts
  const canOpenMoreMenu = !isEditorReadOnly; // Build-with: no-op edit/delete actions, hide entirely

  const devPinnedLibrariesCount = useMemo(() => {
    const pins = customComponentLibraries ?? {};
    // normalizePin handles legacy pins stored as { revisionId: 'dev:...' } — without it,
    // an imported/older object-shaped dev pin slips past this check and can be saved
    // into an app version, defeating the dev-build guard below.
    return Object.values(pins).filter((value) => {
      const pin = normalizePin(value);
      return typeof pin === 'string' && pin.startsWith('dev:');
    }).length;
  }, [customComponentLibraries]);

  const isCodeApp = useCodeMode();
  const isSaveVersionBlockedByDevPin = canCreateVersion && devPinnedLibrariesCount > 0 && !isCodeApp;
  // Where the workspace needs reviewers, only an approved draft is saved: the button says so before the modal opens.
  const saveGate = useSaveGate(appId, version.id, canCreateVersion && showActions && !isEditorReadOnly);
  const saveAction = saveVersionAction(saveGate);
  const saveBlockedReason = isSaveVersionBlockedByDevPin
    ? `Cannot save: ${devPinnedLibrariesCount} custom component librar${
        devPinnedLibrariesCount === 1 ? 'y is' : 'ies are'
      } pinned to a developer preview build. Select a published revision before saving this version.`
    : saveAction.reason;
  // The review panel's next step after an approval of a draft: the same Save version this row's button does.
  useVersionActionRequest(
    'save',
    version.id,
    () => canCreateVersion && !isEditorReadOnly && !saveBlockedReason && onCreateVersion?.(version)
  );

  const renderMenu = (
    <Popover
      id={cx(`popover-positioned-bottom-end`, { 'dark-theme theme-dark': darkMode })}
      className={cx({ 'dark-theme theme-dark': darkMode })}
      style={{ minWidth: '160px', zIndex: 1065 }}
    >
      <Popover.Body className={cx('d-flex flex-column p-0', { 'dark-theme theme-dark': darkMode })}>
        {!isGitSyncDraft && isDraft && (
          <ToolTip message="Saved versions cannot be edited" placement="left" show={isEditDisabled}>
            <div
              className={cx('dropdown-item tj-text-xsm', {
                'cursor-pointer': !isEditDisabled,
                'cursor-not-allowed': isEditDisabled,
                'dark-theme theme-dark': darkMode,
              })}
              style={isEditDisabled ? { opacity: 0.5 } : {}}
              onClick={(e) => {
                e.stopPropagation();
                if (isEditDisabled) return;
                onEdit?.(version);
                document.body.click();
              }}
              aria-disabled={isEditDisabled}
              data-cy={`${version.name.toLowerCase().replace(/\s+/g, '-')}-edit-version-button`}
            >
              Edit details
            </div>
          </ToolTip>
        )}
        {!isReleased && (
          <div
            className={cx('dropdown-item cursor-pointer tj-text-xsm text-danger', {
              'dark-theme theme-dark': darkMode,
            })}
            onClick={(e) => {
              e.stopPropagation();
              onDelete?.(version);
              document.body.click(); // Close popover
            }}
            data-cy={`${version.name.toLowerCase().replace(/\s+/g, '-')}-delete-version-button`}
          >
            Delete version
          </div>
        )}
      </Popover.Body>
    </Popover>
  );

  const isDisabled = Boolean(version.isGitOnly);

  const tooltipContent = (createdFromVersionName || version.description) && (
    <div>
      <div
        style={{
          padding: '12px',
          borderBottom: '1px solid var(--border-weak)',
          fontWeight: 500,
          fontSize: '12px',
          lineHeight: '18px',
          color: 'var(--text-default)',
        }}
      >
        {version.name}
      </div>
      <div style={{ padding: '12px 12px 8px' }}>
        {sourceBranchName ? (
          <div
            style={{
              fontSize: '12px',
              lineHeight: '18px',
              color: 'var(--text-default)',
              marginBottom: '4px',
              fontWeight: 400,
            }}
          >
            Version created from {sourceBranchName}
          </div>
        ) : (
          createdFromVersionName && (
            <div
              style={{
                fontSize: '12px',
                lineHeight: '18px',
                color: 'var(--text-default)',
                marginBottom: '4px',
                fontWeight: 400,
              }}
            >
              created from {createdFromVersionName}
            </div>
          )
        )}
        {version.description && (
          <div
            style={{
              fontSize: '12px',
              lineHeight: '18px',
              color: 'var(--text-placeholder)',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}
          >
            {version.description}
          </div>
        )}
      </div>
    </div>
  );

  const versionItem = (
    <div
      className={cx('version-dropdown-item', {
        'cursor-pointer': !isDisabled,
        'cursor-default': isDisabled,
        'git-only': isDisabled,
      })}
      onClick={() => !isDisabled && onSelect(version)}
      onMouseEnter={() => setIsHoveringItem(true)}
      onMouseLeave={() => setIsHoveringItem(false)}
      style={{ padding: '6px', borderRadius: '6px' }}
    >
      <div className="d-flex align-items-start" style={{ gap: '8px' }}>
        <div style={{ width: '16px', height: '16px', flexShrink: 0 }} data-cy="selected-version-icon">
          {isSelected && <SolidIcon name="tickv3" alt="selected" width="16" height="16" />}
        </div>

        <div className="flex-grow-1" style={{ minWidth: '0px' }} data-cy="version-name">
          <div className="d-flex align-items-center justify-content-between" style={{ gap: '8px' }}>
            <div className="d-flex align-items-center" style={{ gap: '8px', minWidth: 0 }}>
              <div
                style={{
                  color: isDisabled ? 'var(--text-disabled)' : 'var(--text-default)',
                  fontSize: '13px',
                  lineHeight: '18px',
                  fontWeight: 400,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
                data-cy={`${version.name.toLowerCase().replace(/\s+/g, '-')}-version-name`}
              >
                {displayName}
              </div>

              {/* Source branch tag — this version was saved from a feature branch draft */}
              {sourceBranchName && (
                <ToolTip message={`Version created from ${sourceBranchName}`} placement="top">
                  <span
                    className="tj-text-xsm"
                    style={{
                      backgroundColor: 'var(--slate3)',
                      color: 'var(--slate11)',
                      padding: '0 8px',
                      borderRadius: '4px',
                      fontWeight: 400,
                      lineHeight: '18px',
                      flexShrink: 0,
                      display: 'inline-block',
                      maxWidth: '100px',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      verticalAlign: 'middle',
                    }}
                    data-cy={`${version.name.toLowerCase().replace(/\s+/g, '-')}-source-branch-tag`}
                  >
                    {sourceBranchName}
                  </span>
                </ToolTip>
              )}

              {/* Draft tag */}
              {isDraft && (
                <span
                  className="tj-text-xsm"
                  style={{
                    backgroundColor: 'var(--orange3)',
                    color: 'var(--orange11)',
                    padding: '0 8px',
                    borderRadius: '4px',
                    fontWeight: 400,
                    lineHeight: '18px',
                    flexShrink: 0,
                  }}
                  data-cy={`${version.name.toLowerCase().replace(/\s+/g, '-')}-draft-tag`}
                >
                  Draft
                </span>
              )}

              {/* Released tag */}
              {isReleased && !isDraft && (
                <span
                  className="tj-text-xsm"
                  style={{
                    backgroundColor: 'var(--grass3)',
                    color: 'var(--grass11)',
                    padding: '0 8px',
                    borderRadius: '4px',
                    fontWeight: 400,
                    lineHeight: '18px',
                    flexShrink: 0,
                  }}
                  data-cy={`${version.name.toLowerCase().replace(/\s+/g, '-')}-released-tag`}
                >
                  Released
                </span>
              )}

              {/* Unsynced indicator: this saved version is a local copy that hasn't been
                  pushed to git yet. Purely informational — no click action, hover-only.
                  Only meaningful when git sync is actually configured for the org — in a
                  non-git workspace isSynced isn't a signal worth surfacing. */}
              {!isDraft && isGitSyncEnabled && isAppSyncedToGit && version.isSynced === false && (
                <ToolTip message="Version not synced in remote git" placement="top">
                  <div
                    className="d-flex align-items-center"
                    style={{ flexShrink: 0, visibility: isHoveringItem ? 'visible' : 'hidden' }}
                    data-cy={`${version.name.toLowerCase().replace(/\s+/g, '-')}-unsynced-icon`}
                  >
                    <SolidIcon name="warning" width="14" fill="#E54D2E" />
                  </div>
                </ToolTip>
              )}
            </div>

            {/* Action buttons */}
            {showActions && (
              <div
                className="d-flex align-items-center"
                style={{ gap: '4px', flexShrink: 0 }}
                onMouseEnter={() => setIsHoveringActionButtons(true)}
                onMouseLeave={() => setIsHoveringActionButtons(false)}
              >
                {isDisabled && (
                  <Button
                    variant="outline"
                    size="small"
                    disabled={isPulling}
                    isLoading={isPulling}
                    className={cx(
                      'version-pull-btn',
                      { 'dark-theme theme-dark': darkMode },
                      'hover:tw-bg-button-secondary'
                    )}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!isPulling) onPull?.(version, gitStatus);
                    }}
                    data-cy={`${version.name.toLowerCase().replace(/\s+/g, '-')}-pull-version-button`}
                    style={{
                      padding: '2px 8px',
                      fontSize: '11px',
                      height: 'auto',
                      color: 'var(--text-default)',
                      fontWeight: 400,
                      borderRadius: '4px',
                      visibility: isHoveringItem || isPulling ? 'visible' : 'hidden',
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <IconArrowBarToDown size={12} stroke={2} color="var(--text-default)" />
                      Pull
                    </span>
                  </Button>
                )}

                {!isDisabled && (
                  <>
                    {/* Promote button - shown for versions that can be promoted */}
                    {canPromote && <PromoteVersionButton version={version} variant="inline" darkMode={darkMode} />}

                    {/* Release button - shown in production environment */}
                    {canRelease && <ReleaseVersionButton version={version} variant="inline" darkMode={darkMode} />}

                    {/* Create version button - shown for drafts */}
                    {canCreateVersion && (
                      <ToolTip
                        message={saveBlockedReason ?? ''}
                        placement="bottom"
                        show={!!saveBlockedReason}
                        width="280px"
                      >
                        <span>
                          <Button
                            variant="outline"
                            size="small"
                            disabled={isEditorReadOnly || !!saveBlockedReason}
                            className={cx('version-action-btn', { 'dark-theme theme-dark': darkMode })}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (saveBlockedReason) return;
                              setOpenMenuVersionId?.(null);
                              onCreateVersion?.(version);
                            }}
                            data-cy={`${version.name.toLowerCase().replace(/\s+/g, '-')}-save-version-button`}
                          >
                            Save version
                          </Button>
                        </span>
                      </ToolTip>
                    )}

                    {/* More menu */}
                    {canOpenMoreMenu && !(isGitSyncEnabled && isReleased) && (
                      <OverlayTrigger
                        trigger="click"
                        placement="bottom-end"
                        overlay={renderMenu}
                        rootClose
                        show={openMenuVersionId === version.id}
                        onToggle={(show) => {
                          setIsMoreMenuOpen(show);
                          setOpenMenuVersionId?.(show ? version.id : null);
                        }}
                      >
                        <Button
                          variant="ghost"
                          size="small"
                          iconOnly
                          leadingIcon="morevertical01"
                          aria-label={`${version.name} options`}
                          className={cx({ 'dark-theme theme-dark': darkMode })}
                          onClick={(e) => e.stopPropagation()}
                          data-cy={`${version.name.toLowerCase().replace(/\s+/g, '-')}-version-more-menu-button`}
                        />
                      </OverlayTrigger>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Version metadata (created from and description combined) */}
          {(isGitSyncDraft || createdFromVersionName || version.description) && (
            <div
              ref={metadataRef}
              className="tj-text-xsm"
              style={{
                color: isDisabled ? 'var(--text-disabled)' : 'var(--text-placeholder)',
                marginTop: '2px',
                fontSize: '12px',
                lineHeight: '16px',
                maxWidth: '95%',
                minWidth: '95%',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              data-cy={`${version.name.toLowerCase().replace(/\s+/g, '-')}-version-creation-details`}
            >
              {!isGitSyncDraft &&
                !sourceBranchName &&
                createdFromVersionName &&
                `created from ${createdFromVersionName}`}
              {!isGitSyncDraft && !sourceBranchName && createdFromVersionName && version.description && ' | '}
              {effectiveDescription}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  if (showMetadataTooltip && tooltipContent) {
    return (
      <OverlayTrigger
        placement="left-start"
        show={isHoveringItem && !isHoveringActionButtons && !isMoreMenuOpen && !isPulling}
        overlay={
          <Tooltip className="version-tooltip" style={{ width: '300px' }}>
            {tooltipContent}
          </Tooltip>
        }
      >
        {versionItem}
      </OverlayTrigger>
    );
  }

  return versionItem;
};

export default VersionDropdownItem;
