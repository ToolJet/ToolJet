import React from 'react';
import { AlertCircle, Database, ExternalLink, LayoutGrid, Puzzle, Workflow, X } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/Rocket/Dialog/Dialog';
import { Button } from '@/components/ui/Rocket/Button/Button';
import { getWorkspaceId } from '@/_helpers/utils';
import { appendBranchName } from '@/_helpers/active-branch';

const TYPE_ICON_MAP = {
  app: LayoutGrid,
  module: Puzzle,
  workflow: Workflow,
  datasource: Database,
};

// Apps, modules and workflows share the editor route (slug-based); datasources have their own page.
// The link carries `?branch=<name>`: a new tab has no branch of its own and would otherwise open on
// the user's last-used branch, which another tab may have switched away from the blocked pull's.
type Resource = { type: string; id: string; name: string; slug?: string };
type ConflictError = { data?: { message?: string }; error?: string };
type Props = {
  show: boolean;
  resources: Resource[];
  branchName?: string | null;
  onClose: () => void;
  title?: string;
  description?: React.ReactNode;
  primaryLabel?: string;
  secondaryAction?: { label: string; onClick: () => void } | null;
};

function resourceUrl(resource: Resource, branchName?: string | null) {
  const workspaceId = getWorkspaceId();
  const path =
    resource.type === 'datasource'
      ? `/${workspaceId}/data-sources/${resource.id}`
      : `/${workspaceId}/apps/${resource.slug || resource.id}`;
  // undefined (not null) so appendBranchName falls back to the current URL's branch.
  return appendBranchName(path, branchName || undefined);
}

/**
 * The resources a pull was blocked on, from the 409 the server throws when one of them has
 * uncommitted changes (assertNoUncommittedChangesForPull / assertNoUncommittedChangesForAppPull,
 * server/ee/workspace-branches/service.ts). Null when the error is anything else.
 */
export function parseUncommittedChangesConflict(error?: ConflictError | null): Resource[] | null {
  try {
    const parsed = JSON.parse(error?.data?.message || error?.error || '{}');
    return parsed?.code === 'UNCOMMITTED_CHANGES' ? parsed.resources || [] : null;
  } catch {
    return null;
  }
}

const PULL_BLOCKED_DESCRIPTION =
  'You cannot pull from git without committing all changes in this branch. Commit changes across the following resources and try again.';

/**
 * Lists the apps/modules/datasources on a branch that have uncommitted changes, each with an Open
 * link. By default it is the blocked-pull message (assertNoUncommittedChangesForPull,
 * server/ee/workspace-branches/service.ts): a pull can span many resources across types, so this
 * lists all of them instead of offering one auto-commit action. Callers can swap the copy and add
 * a secondary action (e.g. the warning before turning multi-branch on).
 *
 * @param branchName the branch the resources are on; Open links open them there.
 * @param title / description override the heading and body.
 * @param primaryLabel the closing button's label.
 * @param secondaryAction { label, onClick } shown in place of "Read docs".
 */
export function UncommittedChangesPullModal({
  show,
  resources,
  branchName,
  onClose,
  title = 'Uncommitted changes detected',
  description = PULL_BLOCKED_DESCRIPTION,
  primaryLabel = 'I understand',
  secondaryAction = null,
}: Props) {
  if (!show) return null;

  return (
    <Dialog open={show} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="small" showCloseButton={false} onInteractOutside={(event) => event.preventDefault()}>
        <div className="tw-relative tw-flex tw-flex-col tw-gap-2 tw-p-5">
          <Button
            variant="ghost"
            iconOnly
            size="small"
            className="tw-absolute tw-right-4 tw-top-4"
            aria-label="Close"
            onClick={onClose}
            data-cy="uncommitted-changes-pull-modal-close-button"
          >
            <X />
          </Button>
          <AlertCircle size={40} className="tw-shrink-0 tw-text-icon-accent" />
          <DialogTitle className="tw-font-title-heavy-large" data-cy="uncommitted-changes-modal-title">
            {title}
          </DialogTitle>
          <DialogDescription className="tw-m-0 tw-font-body-default tw-text-text-placeholder">
            {description}
          </DialogDescription>
          <div className="tw-flex tw-max-h-[220px] tw-flex-col tw-gap-1 tw-overflow-y-auto">
            {resources.map((resource) => {
              const Icon = TYPE_ICON_MAP[resource.type as keyof typeof TYPE_ICON_MAP] || LayoutGrid;
              return (
                <div
                  key={`${resource.type}-${resource.id}`}
                  className="tw-flex tw-items-center tw-justify-between tw-rounded-md tw-border tw-border-solid tw-border-border-weak tw-p-2"
                >
                  <div className="tw-flex tw-min-w-0 tw-items-center tw-gap-2">
                    <Icon size={16} className="tw-shrink-0 tw-text-icon-default" />
                    <span className="tw-truncate tw-font-body-default tw-text-text-default">{resource.name}</span>
                  </div>
                  <a
                    href={resourceUrl(resource, branchName)}
                    target="_blank"
                    rel="noreferrer"
                    className="tw-flex tw-shrink-0 tw-items-center tw-gap-1 tw-font-body-default tw-text-text-accent"
                    data-cy={`open-${resource.type}-${resource.id}`}
                  >
                    Open <ExternalLink size={12} />
                  </a>
                </div>
              );
            })}
          </div>
          <div className="tw-mt-2 tw-flex tw-justify-between">
            {secondaryAction ? (
              <Button
                size="large"
                variant="ghost"
                onClick={secondaryAction.onClick}
                data-cy="uncommitted-changes-secondary-button"
              >
                {secondaryAction.label}
              </Button>
            ) : (
              <Button size="large" variant="ghost" asChild>
                <a
                  href="https://docs.tooljet.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  data-cy="uncommitted-changes-pull-read-docs-button"
                >
                  Read docs
                </a>
              </Button>
            )}
            <Button
              size="large"
              variant="primary"
              onClick={onClose}
              data-cy="uncommitted-changes-pull-understand-button"
            >
              {primaryLabel}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default UncommittedChangesPullModal;
