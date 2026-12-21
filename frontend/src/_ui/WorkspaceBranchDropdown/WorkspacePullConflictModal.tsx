import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CircleCheck,
  Copy,
  ChevronDown,
  LayoutGrid,
  Puzzle,
  Workflow,
  Database,
  Folder,
  Table,
  AlertTriangle,
  X,
} from 'lucide-react';
import cx from 'classnames';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { buildConflictReport } from './conflictReport';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/Rocket/Dialog/Dialog';
import { Button } from '@/components/ui/Rocket/Button/Button';
import { Checkbox } from '@/components/ui/Rocket/Checkbox/Checkbox';
import { Tooltip, TooltipProvider, TooltipTrigger, TooltipContent } from '@/components/ui/Rocket/Tooltip/Tooltip';
import { TruncatingText } from '@/components/ui/Rocket/TruncatingText/TruncatingText';
import { Tag } from '@/components/ui/Rocket/Tag/Tag';

const RESOURCE_ICONS = {
  apps: LayoutGrid,
  module: Puzzle,
  workflows: Workflow,
  datasource: Database,
  folder: Folder,
  table: Table,
};

function ResourceIcon({ type }: { type: keyof typeof TYPE_ICON_MAP }) {
  const Icon = RESOURCE_ICONS[TYPE_ICON_MAP[type] as keyof typeof RESOURCE_ICONS] || LayoutGrid;
  return <Icon size={16} className="tw-shrink-0 tw-text-icon-default" />;
}

type ConflictGroup = {
  type: keyof typeof TYPE_ICON_MAP;
  conflictField: string;
  conflictKey?: string;
  label?: string;
  conflicts: any[];
};
type Resource = { type: keyof typeof TYPE_ICON_MAP; name: string; coRelationId?: string; id?: string };
type Props = {
  show: boolean;
  onClose: () => void;
  conflictGroups?: ConflictGroup[];
  multiDraftResources?: Resource[];
  context?: string;
  onResolve?: (resolutions: any[]) => any;
  branchName?: string;
};

const TYPE_ICON_MAP = {
  app: 'apps',
  module: 'module',
  workflow: 'workflows',
  datasource: 'datasource',
  folder: 'folder',
  table: 'table',
};

const CONFLICT_SECTION_HEADER_MAP = {
  'app-name': 'App name',
  'app-slug': 'App slug',
  'module-name': 'Module name',
  'module-slug': 'Module slug',
  'workflow-name': 'Workflow name',
  'folder-folder': 'Folder name',
  'datasource-name': 'Data source name',
  'table-name': 'Table name',
  // Deleted/deactivated by git but still referenced locally — pull can't proceed
  // until the reference is removed, so these are always manual-resolution only.
  'module-in_use': 'Module in use',
  'datasource-in_use': 'Data source in use',
  // Legacy name containing '/', pushed before name validation existed — always
  // manual-resolution only (nothing to sync, the name must be fixed at the source).
  // Just the resource type: the section heading already says "Invalid name".
  'app-invalid_name': 'App',
  'module-invalid_name': 'Module',
  'workflow-invalid_name': 'Workflow',
  'datasource-invalid_name': 'Data source',
};

const LOCAL_STATUSES = ['existing', 'local'];
const REMOTE_STATUSES = ['incoming', 'remote'];

// "existing"/"local" is always the local side, so it's always labeled "Local".
// "incoming"/"remote" is only genuinely "Remote" when the group also has a local
// counterpart to contrast it with. When a group is entirely one-sided (two
// entries colliding with each other, neither one local), calling either "Remote"
// would wrongly imply the other is local — pull's incoming-vs-incoming case keeps
// "Incoming pull", and push/import's remote-vs-remote case shows plain "Incoming".
function getConflictItemBadge(item: any, group: ConflictGroup) {
  const hasLocalCounterpart = group.conflicts.some((c) => LOCAL_STATUSES.includes(c.status));

  if (item.status === 'existing' || item.status === 'local') return { label: 'Local', variant: 'local' };
  if (item.status === 'incoming') {
    return hasLocalCounterpart ? { label: 'Remote', variant: 'remote' } : { label: 'Incoming pull', variant: 'local' };
  }
  if (item.status === 'remote') {
    return hasLocalCounterpart ? { label: 'Remote', variant: 'remote' } : { label: 'Incoming', variant: 'local' };
  }
  // Push name conflict statuses
  if (item.status === 'unsynced') return { label: 'Unsynced', variant: 'local' };
  if (item.status === 'on-branch')
    return { label: item.targetBranchName ? `On ${item.targetBranchName}` : 'On branch', variant: 'remote' };
  return { label: item.status, variant: item.status };
}

const TYPE_LABEL_MAP = {
  app: 'App',
  module: 'Module',
  workflow: 'Workflow',
  datasource: 'Data source',
  folder: 'Folder',
  table: 'Table',
};

// Modal row → report issue.
function groupToReportIssue(
  group: ConflictGroup,
  { resolution, hideBadges }: { resolution: string; hideBadges: boolean }
) {
  const typeLabel = TYPE_LABEL_MAP[group.type] || group.type;
  const fieldLabel =
    CONFLICT_SECTION_HEADER_MAP[`${group.type}-${group.conflictField}` as keyof typeof CONFLICT_SECTION_HEADER_MAP] ||
    group.label ||
    typeLabel;
  const value = group.conflictKey || group.conflicts?.[0]?.name;
  const conflicts = group.conflicts || [];

  if (group.conflictField === 'in_use') {
    return {
      issue: fieldLabel,
      value,
      details: 'Still used by the local app(s) listed below',
      resolution,
      resources: conflicts.map((c) => ({ type: 'App', name: c.name, id: c.coRelationId })),
    };
  }

  const isInvalidName = group.conflictField === 'invalid_name';
  return {
    issue: isInvalidName ? `Invalid ${typeLabel.toLowerCase()} name` : `Duplicate ${fieldLabel.toLowerCase()}`,
    value,
    details: isInvalidName ? "Resource names cannot include '/'" : undefined,
    resolution,
    resources: conflicts.map((c) => ({
      type: typeLabel,
      name: c.name,
      id: c.coRelationId,
      origin: hideBadges || isInvalidName ? undefined : getConflictItemBadge(c, group).label,
    })),
  };
}

// e.g. "Workflows with multiple draft versions"; mixed types read "Resources".
function multiDraftTitle(resources: Resource[]) {
  const types = new Set(resources.map((r) => r.type));
  const label = types.size === 1 ? TYPE_LABEL_MAP[[...types][0]] : null;
  return `${label ? `${label}s` : 'Resources'} with multiple draft versions`;
}

function MultiDraftSection({ resources }: { resources: Resource[] }) {
  const [isExpanded, setIsExpanded] = useState(false);

  if (!resources?.length) return null;

  return (
    <div className="tw-flex tw-flex-col tw-gap-2">
      <div className="tw-flex tw-items-center tw-gap-2">
        <span className="tw-font-title-medium">{multiDraftTitle(resources)}</span>
        <Tag variant="warning">{resources.length}</Tag>
      </div>
      <p className="tw-m-0 tw-font-body-default tw-text-text-placeholder">
        All resources must have exactly one draft version to pull from git
      </p>
      <div className="tw-rounded-md tw-border tw-border-solid tw-border-border-weak">
        <div className="tw-border-b tw-border-border-weak last:tw-border-b-0">
          <button
            type="button"
            className={cx(
              'tw-flex tw-w-full tw-items-center tw-justify-between tw-gap-2 tw-border-0 tw-bg-transparent tw-p-3 tw-text-text-default',
              { 'tw-bg-interactive-hover': isExpanded }
            )}
            onClick={() => setIsExpanded((v) => !v)}
          >
            <span className="tw-flex tw-min-w-0 tw-flex-1 tw-items-center tw-gap-2">Resources</span>
            <ChevronDown size={14} className="tw-text-icon-default" />
          </button>
          {isExpanded && (
            <div className="tw-flex tw-flex-col tw-gap-2 tw-p-3">
              {resources.map((resource, idx) => (
                <div key={idx} className="tw-flex tw-items-center tw-gap-2">
                  <ResourceIcon type={resource.type} />
                  <span className="tw-min-w-0 tw-flex-1 tw-break-all">{resource.name}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ConflictRow({
  group,
  isExpanded,
  isSyncable,
  isChecked,
  isCheckDisabled,
  onToggleExpanded,
  onToggleChecked,
  hideBadges,
}: {
  group: ConflictGroup;
  isExpanded: boolean;
  isSyncable: boolean;
  isChecked?: boolean;
  isCheckDisabled?: boolean;
  onToggleExpanded: () => void;
  onToggleChecked?: () => void;
  hideBadges: boolean;
}) {
  return (
    <div className="tw-border-b tw-border-border-weak last:tw-border-b-0">
      <div
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onToggleExpanded();
          }
        }}
        className={cx(
          'tw-flex tw-w-full tw-items-center tw-justify-between tw-gap-2 tw-border-0 tw-bg-transparent tw-p-3 tw-text-text-default',
          { 'tw-bg-interactive-hover': isExpanded }
        )}
        onClick={onToggleExpanded}
      >
        <span className="tw-flex tw-min-w-0 tw-flex-1 tw-items-center tw-gap-2">
          {isSyncable && (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="tw-inline-flex" onClick={(e) => e.stopPropagation()}>
                    <Checkbox
                      checked={isChecked}
                      disabled={isCheckDisabled}
                      onCheckedChange={isCheckDisabled ? undefined : onToggleChecked}
                    />
                  </span>
                </TooltipTrigger>
                {isCheckDisabled && (
                  <TooltipContent>Resolve multiple drafts before syncing this resource</TooltipContent>
                )}
              </Tooltip>
            </TooltipProvider>
          )}
          <TruncatingText className="tw-flex-1 tw-min-w-0 tw-max-w-[260px] tw-text-left">
            {(() => {
              const label =
                CONFLICT_SECTION_HEADER_MAP[
                  `${group.type}-${group.conflictField}` as keyof typeof CONFLICT_SECTION_HEADER_MAP
                ] || group.label;
              const name = group.conflictKey || group.conflicts?.[0]?.name;
              return name ? `${label} - '${name}'` : label;
            })()}
          </TruncatingText>
        </span>
        <ChevronDown size={14} className="tw-text-icon-default" />
      </div>

      {isExpanded && (
        <div className="tw-flex tw-flex-col tw-gap-2 tw-p-3">
          {group.conflictField === 'in_use'
            ? // In-use conflicts list *consuming apps*, not local/remote copies of the
              // same resource — spell out the relationship directly instead of the
              // generic name + Local/Remote badge used for name/slug conflicts.
              group.conflicts.map((item, itemIdx) => (
                <div key={itemIdx} className="tw-flex tw-items-center tw-gap-2">
                  <LayoutGrid size={16} className="tw-text-icon-default" />
                  <span className="tw-min-w-0 tw-flex-1 tw-break-all">
                    Used in <strong>{item.name}</strong>
                  </span>
                </div>
              ))
            : group.conflicts.map((item, itemIdx) => {
                const badge = getConflictItemBadge(item, group);
                return (
                  <div key={itemIdx} className="tw-flex tw-items-center tw-gap-2">
                    <ResourceIcon type={group.type} />

                    <span className="tw-min-w-0 tw-flex-1 tw-break-all">
                      {/* invalid_name: the whole point is showing the offending name itself, not an id. */}
                      {group.conflictField === 'slug' || group.conflictField === 'invalid_name'
                        ? item.name
                        : item.coRelationId
                          ? `#${item.coRelationId.slice(0, 8)}`
                          : item.name}
                    </span>

                    {/* invalid_name is one-sided — no counterpart for the badge to contrast against. */}
                    {!hideBadges && group.conflictField !== 'invalid_name' && (
                      <Tag variant={badge.variant === 'remote' ? 'background' : 'neutral'}>{badge.label}</Tag>
                    )}
                  </div>
                );
              })}
        </div>
      )}
    </div>
  );
}

export function PullConflictModal({
  show,
  onClose,
  conflictGroups = [],
  multiDraftResources = [],
  context,
  onResolve,
  // Defaults to the active branch.
  branchName,
}: Props) {
  const [expandedManual, setExpandedManual] = useState(() => new Set<number>());
  const [expandedSyncable, setExpandedSyncable] = useState(() => new Set([0]));
  const [selectedSyncable, setSelectedSyncable] = useState(() => new Set<number>());
  const currentBranchName = useWorkspaceBranchesStore((state: any) => state.currentBranch?.name);
  // Copy error dialog state.
  const [copiedReport, setCopiedReport] = useState<ReturnType<typeof buildConflictReport> | null>(null);
  const [reportFormat, setReportFormat] = useState<'text' | 'json'>('text');
  const [copiedFormat, setCopiedFormat] = useState<'text' | 'json'>('text');
  const [copyFailed, setCopyFailed] = useState(false);
  const [justCopied, setJustCopied] = useState(false);
  const justCopiedTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(justCopiedTimerRef.current), []);

  if (!show) return null;

  const isImport = context === 'import';
  const isBranchCreation = context === 'branch-creation';
  const isBranchSwitch = context === 'branch-switch';
  // Detect the push_name_conflict shape ('unsynced'/'on-branch' statuses) directly, since
  // some push call sites forward this 409 without setting context === 'push-name'.
  const isPushNameConflict =
    context === 'push-name' ||
    conflictGroups.some((g) => g.conflicts?.some((c) => c.status === 'unsynced' || c.status === 'on-branch'));
  const isPushConflict =
    !isImport &&
    !isPushNameConflict &&
    conflictGroups.some((g) => g.conflicts?.some((c) => c.status === 'local' || c.status === 'remote'));
  // Status-based push detection can't tell a pull-app conflict from a push one; the caller can.
  const describesPush = (isPushNameConflict || isPushConflict) && context !== 'pull';
  const isPullOnly = !isBranchCreation && !isBranchSwitch && !isPushConflict && !isImport && !isPushNameConflict;
  // Pull and import both bring in resources from git and can selectively sync a
  // conflicting one; push/branch-creation/branch-switch have no "remote version to
  // take" concept for a name conflict, so they stay manual-only.
  const isSyncEligible = isPullOnly || isImport;
  // Show badges for push-name conflicts so Unsynced/On-branch labels are visible.
  const hideBadges = !isSyncEligible && !isPushNameConflict;

  // Branch-creation/switch/import checked first so the more specific title wins on overlap.
  const title = (() => {
    if (isBranchCreation) return 'Cannot create branch';
    if (isBranchSwitch) return 'Cannot open branch';
    if (isImport) return 'Cannot import resources';
    if (describesPush) return 'Cannot push resources';
    return 'Cannot pull branch';
  })();

  // A name conflict is only syncable when it's local-vs-remote (has a real local
  // row to merge identity with or deactivate). "Remote vs remote" — two entries in
  // the same git payload sharing a name, neither one local — has nothing on our
  // side to resolve; both items are on the remote side with no local counterpart,
  // so it must be renamed in git and stays in the manual-resolution bucket.
  // A table is never syncable: pull applies tables by identity, so a name clash is fixed by renaming one side.
  const isSyncableGroup = (g: ConflictGroup) =>
    g.conflictField !== 'slug' &&
    g.type !== 'table' &&
    g.conflicts?.some((c) => LOCAL_STATUSES.includes(c.status)) &&
    g.conflicts?.some((c) => REMOTE_STATUSES.includes(c.status));

  const manualGroups = isSyncEligible ? conflictGroups.filter((g) => !isSyncableGroup(g)) : conflictGroups;
  const syncableGroups = isSyncEligible ? conflictGroups.filter(isSyncableGroup) : [];
  // 'in_use' and 'invalid_name' aren't duplicate-name/slug issues — split them out of
  // the generic "duplicate data" manual bucket so each section's title/subtext stays
  // accurate: 'in_use' is a still-referenced local resource, 'invalid_name' is a
  // legacy '/' in the name (pre-dates name validation) that must be renamed at the
  // source, on either side of a push or pull.
  const manualDuplicateGroups = manualGroups.filter(
    (g) => g.conflictField !== 'in_use' && g.conflictField !== 'invalid_name'
  );
  const manualInUseGroups = manualGroups.filter((g) => g.conflictField === 'in_use');
  const manualInvalidNameGroups = manualGroups.filter((g) => g.conflictField === 'invalid_name');

  const action = (() => {
    if (isBranchCreation) return 'Create branch';
    if (isBranchSwitch) return 'Open branch';
    if (isImport) return 'Import resources';
    if (describesPush) return 'Push resources';
    return 'Pull branch';
  })();

  const buildReport = () => {
    const manual = { resolution: 'Manual resolution required', hideBadges };
    const sections = [
      {
        title: multiDraftTitle(multiDraftResources),
        issues: multiDraftResources.map((r) => ({
          issue: 'Multiple draft versions',
          value: r.name,
          details: 'All resources must have exactly one draft version to pull from git',
          resolution: 'Manual resolution required',
          resources: [{ type: TYPE_LABEL_MAP[r.type] || r.type, name: r.name, id: r.coRelationId || r.id }],
        })),
      },
      {
        title: 'Duplicate data (requires manual resolution)',
        issues: manualDuplicateGroups.map((g) => groupToReportIssue(g, manual)),
      },
      {
        title: 'Still in use (requires manual resolution)',
        issues: manualInUseGroups.map((g) => groupToReportIssue(g, manual)),
      },
      {
        title: 'Invalid name (requires manual resolution)',
        issues: manualInvalidNameGroups.map((g) => groupToReportIssue(g, manual)),
      },
      {
        title: 'Duplicate data: Sync from git remote',
        issues: syncableGroups.map((g) =>
          groupToReportIssue(g, { resolution: 'Can be synced from git remote', hideBadges })
        ),
      },
    ];
    return buildConflictReport({ action, branchName: branchName || currentBranchName, sections: sections as never[] });
  };

  const writeToClipboard = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyFailed(false);
      return true;
    } catch {
      setCopyFailed(true);
      return false;
    }
  };

  const handleCopyError = async () => {
    const report = buildReport();
    setCopiedReport(report);
    setReportFormat('text');
    setCopiedFormat('text');
    setJustCopied(false);
    await writeToClipboard(report.text);
  };

  const handleCopyAgain = async () => {
    if (!(await writeToClipboard(copiedReport![reportFormat]))) return;
    setCopiedFormat(reportFormat);
    setJustCopied(true);
    clearTimeout(justCopiedTimerRef.current);
    justCopiedTimerRef.current = setTimeout(() => setJustCopied(false), 2500);
  };

  const closeCopiedReport = () => {
    clearTimeout(justCopiedTimerRef.current);
    setJustCopied(false);
    setCopiedReport(null);
  };

  const copyAgainLabel = (() => {
    if (justCopied) return 'Copied!';
    if (!copyFailed && copiedFormat === reportFormat) return 'Copy';
    return reportFormat === 'json' ? 'Copy as JSON' : 'Copy as text';
  })();

  const toggleInSet = (setState: React.Dispatch<React.SetStateAction<Set<number>>>, idx: number) => {
    setState((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) {
        next.delete(idx);
      } else {
        next.add(idx);
      }
      return next;
    });
  };

  const handleSyncSelected = async () => {
    const resolutions = syncableGroups
      .filter((_, idx) => selectedSyncable.has(idx))
      .map((group) => {
        const remoteItem = group.conflicts.find((c) => REMOTE_STATUSES.includes(c.status));
        const localItem = group.conflicts.find((c) => LOCAL_STATUSES.includes(c.status));
        return {
          type: group.type,
          existingCoRelationId: localItem?.coRelationId,
          incomingCoRelationId: remoteItem?.coRelationId,
        };
      })
      .filter((r) => r.existingCoRelationId && r.incomingCoRelationId);

    if (resolutions.length === 0) return;

    await onResolve?.(resolutions);
  };

  return (
    <Dialog open={show} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="default" showCloseButton={false} onEscapeKeyDown={(event) => event.preventDefault()}>
        {/* HEADER */}
        <div className="tw-flex tw-items-center tw-justify-between tw-px-5 tw-pt-5">
          <div className="tw-flex tw-items-center">
            <AlertTriangle size={24} className="tw-text-icon-warning" />
          </div>
          <button
            type="button"
            className="tw-border-0 tw-bg-transparent tw-p-1"
            onClick={onClose}
            aria-label="Close modal"
          >
            <X size={16} className="tw-text-icon-default" />
          </button>
        </div>

        {/* BODY */}
        <div className="tw-flex tw-max-h-[65vh] tw-flex-col tw-gap-3 tw-overflow-y-auto tw-px-5">
          <DialogTitle className="tw-font-title-heavy-large">{title}</DialogTitle>

          <DialogDescription className="tw-font-body-default tw-text-text-placeholder">
            {/* Every category gets one generic line regardless of conflict type — always all-manual, nothing to differentiate. */}
            {describesPush
              ? 'The following resources have errors and cannot be pushed to git remote. Read docs to resolve the errors and try again.'
              : (() => {
                  if (isBranchCreation)
                    return 'The following resources have errors and cannot be created. Read docs to resolve the errors and try again.';
                  if (isBranchSwitch)
                    return 'The following resources have errors and cannot be opened. Read docs to resolve the errors and try again.';
                  if (isImport)
                    return 'The following resources have errors and cannot be imported. Read docs to resolve the errors and try again.';
                  return 'The following resources have errors and cannot be pulled from git remote. Read docs to resolve the errors and try again.';
                })()}
          </DialogDescription>
          {/* Bulleted category summary removed — each category section below already carries its own
              header + subtext conveying the same thing, so the list was pure duplication. */}

          <div className="tw-flex tw-flex-col tw-gap-4">
            {multiDraftResources.length > 0 && <MultiDraftSection resources={multiDraftResources} />}

            {manualDuplicateGroups.length > 0 && (
              <div className="tw-flex tw-flex-col tw-gap-2">
                <div className="tw-flex tw-items-center tw-gap-2">
                  <span className="tw-font-title-medium">Duplicate data (requires manual resolution)</span>
                  <Tag variant="warning">{manualDuplicateGroups.length}</Tag>
                </div>
                <p className="tw-m-0 tw-font-body-default tw-text-text-placeholder">
                  Resource name &amp; slug must be unique
                </p>
                <div className="tw-rounded-md tw-border tw-border-solid tw-border-border-weak">
                  {manualDuplicateGroups.map((group) => {
                    const idx = manualGroups.indexOf(group);
                    return (
                      <ConflictRow
                        key={idx}
                        group={group}
                        isExpanded={expandedManual.has(idx)}
                        isSyncable={false}
                        hideBadges={hideBadges}
                        onToggleExpanded={() => toggleInSet(setExpandedManual, idx)}
                      />
                    );
                  })}
                </div>
              </div>
            )}

            {manualInUseGroups.length > 0 && (
              <div className="tw-flex tw-flex-col tw-gap-2">
                <div className="tw-flex tw-items-center tw-gap-2">
                  <span className="tw-font-title-medium">Still in use (requires manual resolution)</span>
                  <Tag variant="warning">{manualInUseGroups.length}</Tag>
                </div>
                <p className="tw-m-0 tw-font-body-default tw-text-text-placeholder">
                  Remove the reference from the local app(s) listed below, then try again
                </p>
                <div className="tw-rounded-md tw-border tw-border-solid tw-border-border-weak">
                  {manualInUseGroups.map((group) => {
                    const idx = manualGroups.indexOf(group);
                    return (
                      <ConflictRow
                        key={idx}
                        group={group}
                        isExpanded={expandedManual.has(idx)}
                        isSyncable={false}
                        hideBadges={hideBadges}
                        onToggleExpanded={() => toggleInSet(setExpandedManual, idx)}
                      />
                    );
                  })}
                </div>
              </div>
            )}

            {manualInvalidNameGroups.length > 0 && (
              <div className="tw-flex tw-flex-col tw-gap-2">
                <div className="tw-flex tw-items-center tw-gap-2">
                  <span className="tw-font-title-medium">Invalid name (requires manual resolution)</span>
                  <Tag variant="warning">{manualInvalidNameGroups.length}</Tag>
                </div>
                <p className="tw-m-0 tw-font-body-default tw-text-text-placeholder">
                  Resources cannot include &apos;/&apos; in the name
                </p>
                <div className="tw-rounded-md tw-border tw-border-solid tw-border-border-weak">
                  {manualInvalidNameGroups.map((group) => {
                    const idx = manualGroups.indexOf(group);
                    return (
                      <ConflictRow
                        key={idx}
                        group={group}
                        isExpanded={expandedManual.has(idx)}
                        isSyncable={false}
                        hideBadges={hideBadges}
                        onToggleExpanded={() => toggleInSet(setExpandedManual, idx)}
                      />
                    );
                  })}
                </div>
              </div>
            )}

            {syncableGroups.length > 0 && (
              <div className="tw-flex tw-flex-col tw-gap-2">
                <div className="tw-flex tw-items-center tw-gap-2">
                  <span className="tw-font-title-medium">Duplicate data: Sync from git remote</span>
                  <Tag variant="background">{syncableGroups.length}</Tag>
                </div>
                <p className="tw-m-0 tw-font-body-default tw-text-text-placeholder">
                  Selected resources will be synced from git. Unselected ones will have to be resolved manually before
                  trying again
                </p>
                <div className="tw-rounded-md tw-border tw-border-solid tw-border-border-weak">
                  {syncableGroups.map((group, idx) => (
                    <ConflictRow
                      key={idx}
                      group={group}
                      isExpanded={expandedSyncable.has(idx)}
                      isSyncable
                      isChecked={selectedSyncable.has(idx)}
                      isCheckDisabled={multiDraftResources.some(
                        (r) => r.name === group.conflictKey && r.type === group.type
                      )}
                      hideBadges={hideBadges}
                      onToggleExpanded={() => toggleInSet(setExpandedSyncable, idx)}
                      onToggleChecked={() => toggleInSet(setSelectedSyncable, idx)}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* FOOTER */}
        <div className="tw-flex tw-justify-end tw-gap-2 tw-p-5">
          <Button
            variant="ghost"
            size="medium"
            className="tw-mr-auto"
            onClick={handleCopyError}
            data-cy="conflict-copy-error-button"
          >
            <Copy size={14} className="tw-text-icon-brand" aria-hidden="true" />
            Copy error
          </Button>

          <Button variant="ghost" size="medium" asChild>
            <a
              href="https://docs.tooljet.com/docs/beta/unique-constraint/"
              target="_blank"
              rel="noopener noreferrer"
              data-cy="conflict-read-docs-button"
            >
              Read docs
            </a>
          </Button>

          {(isSyncEligible || syncableGroups.length > 0) && (
            <Button
              variant="primary"
              size="medium"
              disabled={selectedSyncable.size === 0}
              onClick={handleSyncSelected}
              data-cy="conflict-sync-selected-button"
            >
              Sync selected ({selectedSyncable.size})
            </Button>
          )}
        </div>
        {copiedReport && (
          <Dialog open={!!copiedReport} onOpenChange={(open) => !open && closeCopiedReport()}>
            <DialogContent
              showCloseButton={false}
              aria-label="Copied error details"
              aria-labelledby={undefined}
              onInteractOutside={(event) => event.preventDefault()}
              onEscapeKeyDown={(event) => event.preventDefault()}
            >
              <div className="tw-flex tw-items-center tw-gap-2 tw-p-4">
                {copyFailed ? (
                  <AlertTriangle size={16} className="tw-text-icon-warning" />
                ) : (
                  <CircleCheck size={16} className="tw-text-icon-success" aria-hidden="true" />
                )}
                <DialogTitle className="tw-font-title-heavy-large">
                  {copyFailed ? "Couldn't copy to clipboard" : 'Copied to clipboard'}
                </DialogTitle>
                <button
                  type="button"
                  className="tw-border-0 tw-bg-transparent tw-p-1"
                  onClick={closeCopiedReport}
                  aria-label="Close copied details"
                >
                  <X size={16} className="tw-text-icon-default" />
                </button>
              </div>

              <div className="tw-flex tw-flex-col tw-gap-2 tw-px-4">
                <div className="tw-flex tw-items-center tw-justify-between tw-gap-2">
                  <div className="tw-flex tw-gap-1" role="group" aria-label="Format">
                    {(['text', 'json'] as const).map((format) => (
                      <button
                        key={format}
                        type="button"
                        className={cx('tw-rounded tw-border-0 tw-px-2 tw-py-1', {
                          'tw-bg-interactive-selected': reportFormat === format,
                        })}
                        aria-pressed={reportFormat === format}
                        onClick={() => setReportFormat(format)}
                      >
                        {format === 'json' ? 'JSON' : 'Text'}
                      </button>
                    ))}
                  </div>
                  <DialogDescription className="tw-font-body-small tw-text-text-placeholder">
                    {copyFailed
                      ? 'Select the text below and copy it manually'
                      : `Copied as ${copiedFormat === 'json' ? 'JSON' : 'text'}`}
                  </DialogDescription>
                </div>
                <pre
                  className="tw-max-h-[50vh] tw-overflow-auto tw-whitespace-pre-wrap tw-rounded-md tw-bg-background-surface-layer-02 tw-p-3 tw-text-text-default"
                  tabIndex={0}
                  data-cy="conflict-report-preview"
                >
                  {copiedReport![reportFormat]}
                </pre>
              </div>

              <div className="tw-flex tw-justify-end tw-gap-2 tw-p-4">
                <Button variant="ghost" size="medium" onClick={handleCopyAgain} data-cy="conflict-report-copy-button">
                  {justCopied ? (
                    <Check size={14} className="tw-text-icon-success" aria-hidden="true" />
                  ) : (
                    <Copy size={14} className="tw-text-icon-brand" aria-hidden="true" />
                  )}
                  {copyAgainLabel}
                </Button>
                <Button
                  variant="primary"
                  size="medium"
                  onClick={closeCopiedReport}
                  data-cy="conflict-report-done-button"
                >
                  Done
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default PullConflictModal;
