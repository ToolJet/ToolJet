import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Blocks, Lock, SquareArrowOutUpRight, ToyBrick, X } from 'lucide-react';

import { cn } from '@/lib/utils';
import { getPrivateRoute } from '@/_helpers/routes';
import { appendBranchName } from '@/_helpers/active-branch';
import { moduleDependentsQueryOptions } from '@/_services/hooks/appsServiceHooks';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { Button } from '@/components/ui/Rocket/Button/Button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Rocket/Select/Select';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetTitle,
} from '@/components/ui/Rocket/Sheet/Sheet';
import { Skeleton } from '@/components/ui/Rocket/Skeleton/Skeleton';
import Tooltip from '@/components/ui/Rocket/Tooltip';
import TruncatedText from '@/components/ui/Rocket/Tooltip/TruncatedText';

const ALL = 'all';
const LOADING_ROWS = 6;

const TYPE_META = {
  app: { label: 'App', Icon: Blocks, iconClass: 'tw-text-list-icon-blue' },
  module: { label: 'Module', Icon: ToyBrick, iconClass: 'tw-text-list-icon-purple' },
};

// Figma widths: Type 92px, Owner 110px, action 32px; Resource takes the rest.
const TYPE_COL = 'tw-w-[92px] tw-shrink-0';
const OWNER_COL = 'tw-w-[110px] tw-shrink-0';
const ACTION_COL = 'tw-flex tw-w-8 tw-shrink-0 tw-justify-center';

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

function usesVersionLabel({ kind, name }) {
  if (kind === 'version') return `Uses ${name}`;
  if (kind === 'draft') return 'Uses draft';
  return 'No version pinned';
}

function FilterSelect({ id, label, value, onChange, options }) {
  return (
    <div className="tw-flex tw-min-w-0 tw-flex-1 tw-flex-col tw-gap-0.5">
      <label htmlFor={id} className="tw-mb-0 tw-pl-0.5 tw-font-title-default tw-text-text-default">
        {label}
      </label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} data-cy={`${id}-select`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function DependentRow({ dependent, branchName }) {
  const { label, Icon, iconClass } = TYPE_META[dependent.type] ?? TYPE_META.app;
  const subtitle = `${usesVersionLabel(dependent.uses_version)}${dependent.has_access ? '' : ' · No access'}`;
  const editorPath = appendBranchName(getPrivateRoute('editor', { slug: dependent.slug || dependent.id }), branchName);

  return (
    <li className="tw-flex tw-min-h-[42px] tw-items-center tw-gap-3 tw-px-3 tw-py-1" data-cy="module-dependent-row">
      <div className="tw-flex tw-min-w-0 tw-flex-1 tw-flex-col">
        <TruncatedText as="span" content={dependent.name} className="tw-font-title-default tw-text-text-default">
          {dependent.name}
        </TruncatedText>
        <span className="tw-font-body-small tw-text-text-placeholder">{subtitle}</span>
      </div>
      <span className={cn(TYPE_COL, 'tw-flex tw-items-center tw-gap-0.5')}>
        <Icon size={16} className={cn('tw-shrink-0', iconClass)} aria-hidden />
        <span className="tw-font-body-default tw-text-text-default">{label}</span>
      </span>
      <span className={OWNER_COL}>
        <TruncatedText as="span" content={dependent.owner?.name} className="tw-font-body-default tw-text-text-default">
          {dependent.owner?.name ?? '-'}
        </TruncatedText>
      </span>
      <span className={ACTION_COL}>
        {dependent.has_access ? (
          <Link
            to={editorPath}
            target="_blank"
            rel="noreferrer"
            aria-label={`Open ${dependent.name}`}
            className="tw-flex tw-rounded tw-text-icon-default hover:tw-text-icon-strong focus-visible:tw-outline-none focus-visible:tw-ring-2 focus-visible:tw-ring-interactive-focus-outline"
          >
            <SquareArrowOutUpRight size={16} aria-hidden />
          </Link>
        ) : (
          <Tooltip content={`You don't have access to this ${label.toLowerCase()}. Ask its owner for access.`}>
            <span className="tw-flex" aria-label="No access" tabIndex={0}>
              <Lock size={16} className="tw-text-icon-disabled" aria-hidden />
            </span>
          </Tooltip>
        )}
      </span>
    </li>
  );
}

function LoadingRows() {
  return Array.from({ length: LOADING_ROWS }, (_, index) => (
    <li key={index} className="tw-flex tw-h-[42px] tw-items-center tw-gap-3 tw-px-3">
      <div className="tw-flex tw-flex-1 tw-flex-col tw-gap-1">
        <Skeleton className="tw-h-3 tw-w-32" />
        <Skeleton className="tw-h-2.5 tw-w-16" />
      </div>
      <Skeleton className={cn(TYPE_COL, 'tw-h-3')} />
      <Skeleton className={cn(OWNER_COL, 'tw-h-3')} />
      <span className={ACTION_COL} />
    </li>
  ));
}

// Opened from the module list's "Used in" count or the row menu. Counts and version options come from the
// unfiltered request, so the header and dropdowns don't change as filters narrow the list.
export default function ModuleDependenciesDrawer({ moduleDetails, onClose }) {
  const navigate = useNavigate();
  const darkMode = localStorage.getItem('darkMode') === 'true';
  const branchName = useWorkspaceBranchesStore((state) => state.currentBranch?.name);
  const [version, setVersion] = useState(ALL);
  const [type, setType] = useState(ALL);

  const moduleId = moduleDetails.id;
  const summaryQuery = useQuery(moduleDependentsQueryOptions({ moduleId }));
  const listQuery = useQuery(
    moduleDependentsQueryOptions({
      moduleId,
      version: version === ALL ? undefined : version,
      type: type === ALL ? undefined : type,
    })
  );

  const summary = summaryQuery.data?.summary;
  const items = listQuery.data?.items ?? [];
  const filteredTotal = listQuery.data?.summary.total ?? 0;
  const isFiltered = version !== ALL || type !== ALL;

  const versionOptions = [
    { value: ALL, label: 'All versions' },
    ...(summaryQuery.data?.version_options ?? []).map((option) => ({
      value: option.reference_id ?? option.name,
      label: `${option.name} (${option.count})`,
    })),
  ];
  const typeOptions = [
    { value: ALL, label: 'All types' },
    { value: 'app', label: 'Apps' },
    { value: 'module', label: 'Modules' },
  ];

  let description = null;
  if (summary) {
    description =
      summary.total === 0
        ? 'Not used in any app or module yet'
        : `Used in ${plural(summary.total, 'resource')}${
            summary.versions > 0 ? ` across ${plural(summary.versions, 'version')}` : ''
          }`;
  }

  let rows;
  if (listQuery.isPending) {
    rows = <LoadingRows />;
  } else if (listQuery.isError) {
    rows = (
      <li className="tw-flex tw-flex-col tw-items-center tw-gap-2 tw-py-6 tw-text-center">
        <span className="tw-font-body-default tw-text-text-placeholder">
          Couldn&apos;t load where this module is used.
        </span>
        <Button variant="outline" size="medium" onClick={() => listQuery.refetch()}>
          Try again
        </Button>
      </li>
    );
  } else if (items.length === 0) {
    rows = (
      <li className="tw-py-6 tw-text-center tw-font-body-default tw-text-text-placeholder">
        {isFiltered ? 'No resources match these filters.' : 'This module isn’t used in any app or module yet.'}
      </li>
    );
  } else {
    rows = items.map((dependent) => <DependentRow key={dependent.id} dependent={dependent} branchName={branchName} />);
  }

  const openModule = () => {
    onClose();
    navigate(appendBranchName(getPrivateRoute('editor', { slug: moduleDetails.slug || moduleId }), branchName));
  };

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        showCloseButton={false}
        className={cn({ 'dark-theme theme-dark': darkMode })}
        data-cy="module-dependencies-drawer"
      >
        <div className="tw-flex tw-shrink-0 tw-items-center tw-gap-2 tw-border-0 tw-border-b tw-border-solid tw-border-border-weak tw-px-4 tw-py-3">
          <div className="tw-flex tw-min-w-0 tw-flex-1 tw-flex-col tw-gap-0.5">
            <SheetTitle className="tw-truncate tw-font-title-heavy-large">{moduleDetails.name}</SheetTitle>
            <SheetDescription asChild>
              <div className="tw-font-body-default tw-text-text-default">
                {description ?? <Skeleton className="tw-my-1 tw-h-2.5 tw-w-48" />}
              </div>
            </SheetDescription>
          </div>
          <Button variant="ghost" size="medium" iconOnly aria-label="Close" onClick={onClose}>
            <X className="tw-text-icon-strong" />
          </Button>
        </div>

        <SheetBody noPadding className="tw-flex tw-flex-col tw-gap-3 tw-p-4">
          <div className="tw-flex tw-gap-3">
            <FilterSelect
              id="module-dependents-version"
              label="Version"
              value={version}
              onChange={setVersion}
              options={versionOptions}
            />
            <FilterSelect
              id="module-dependents-type"
              label="Type"
              value={type}
              onChange={setType}
              options={typeOptions}
            />
          </div>

          {items.length < filteredTotal && (
            <span className="tw-font-body-default tw-text-text-placeholder">
              Showing {items.length} of {plural(filteredTotal, 'resource')}
            </span>
          )}

          <div className="tw-flex tw-flex-col">
            <div
              aria-hidden
              className="tw-flex tw-items-center tw-gap-3 tw-rounded-md tw-bg-background-surface-layer-02 tw-px-3 tw-py-2 tw-font-title-default tw-text-text-default"
            >
              <span className="tw-flex-1">Resource</span>
              <span className={TYPE_COL}>Type</span>
              <span className={OWNER_COL}>Owner</span>
              <span className={ACTION_COL} />
            </div>
            <ul aria-label="Resources using this module" className="tw-m-0 tw-flex tw-list-none tw-flex-col tw-p-0">
              {rows}
            </ul>
          </div>

          {/* Git-synced apps not loaded yet are counted by the server but can't be listed. */}
          {summary?.unhydrated > 0 && (
            <span className="tw-font-body-default tw-text-text-placeholder">
              Also used in {plural(summary.unhydrated, 'git-synced app')} that{' '}
              {summary.unhydrated === 1 ? 'hasn’t' : 'haven’t'} been loaded yet.
            </span>
          )}
        </SheetBody>

        <SheetFooter className="tw-justify-end tw-px-4 tw-py-3">
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          {moduleDetails.actions?.edit && (
            <Button variant="primary" onClick={openModule}>
              Open module
            </Button>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
