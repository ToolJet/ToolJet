import React, { useState } from 'react';
import {
  Columns3,
  EllipsisVertical,
  FileDown,
  FileSpreadsheet,
  RefreshCcw,
  SquarePen,
  Table2,
  Trash2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/Rocket/Button/Button';
import DropdownMenu, { type DropdownMenuItem, type DropdownMenuSection } from '@/components/ui/Rocket/DropdownMenu';
import Tooltip from '@/components/ui/Rocket/Tooltip';
import { TruncatingText } from '@/components/ui/Rocket/TruncatingText/TruncatingText';
import { Tag } from '@/components/ui/Rocket/Tag/Tag';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { PushAppsModal } from '@/pages/shared/components/GitSyncModals';
import type { IWorkspaceBranchesStore } from '@/_stores/types/workspaceBranchesStore';
import { SCHEMA_ENV_TOOLTIP } from '../constants';
import type { TjdbTable } from '../TooljetDatabaseContext';
import { MigrationSyncDot } from './MigrationSyncDot';
import { useTjdbGitLock } from './useTjdbGitLock';
import { useTableDisplayName } from '../_stores/tjdbStore';

export type TableRowAction = 'edit' | 'addColumn' | 'exportSchema' | 'exportCsv' | 'delete';

export interface TableRowProps {
  table: TjdbTable;
  onSelect: (table: TjdbTable) => void;
  onAction: (action: TableRowAction, table: TjdbTable) => void;
  canEditTjdb: boolean;
  canEditSchema: boolean;
}

// Figma menu: 8px of padding round 32px rows, 180px wide. The group's 4px plus the content's 4px make the 8px.
const MENU_CLASSES = { content: 'tw-w-[196px] tw-py-1', group: 'tw-px-2 tw-py-1' };

export function TableRow({ table, onSelect, onAction, canEditTjdb, canEditSchema }: TableRowProps) {
  const name = useTableDisplayName()(table.table_name);
  const [pushModalOpen, setPushModalOpen] = useState(false);
  const isGitSyncConfigured = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.isGitSyncConfigured);
  const isMultiBranchingEnabled = useWorkspaceBranchesStore(
    (state: IWorkspaceBranchesStore) => state.isMultiBranchingEnabled
  );
  const currentBranch = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.currentBranch);
  const [syncIconHovered, setSyncIconHovered] = useState(false);
  const isOnDefaultBranch = !!(currentBranch?.is_default || currentBranch?.isDefault);
  const isUnsynced =
    isGitSyncConfigured &&
    !!currentBranch &&
    // Single-branch mode pushes from the default branch, multi-branch mode only from the others.
    isOnDefaultBranch !== isMultiBranchingEnabled &&
    table.is_synced === false;
  const slug = String(table.table_name).toLowerCase().replace(/\s+/g, '-');
  // A schema action is blocked either for lack of the TJDB permission (no tooltip) or because the user is not on
  // Development (tooltip). Only the environment block explains itself.
  const blockedByEnvironment = canEditTjdb && !canEditSchema;
  // Git sync can lock this table's schema even in Development; it explains itself the same way.
  const { editLockReason } = useTjdbGitLock();
  const gitLockReason = editLockReason(table);
  const lockTooltip = blockedByEnvironment ? SCHEMA_ENV_TOOLTIP : canEditTjdb ? gitLockReason : null;

  const schemaItem = (item: Omit<DropdownMenuItem, 'disabled' | 'wrapper'>): DropdownMenuItem => ({
    ...item,
    disabled: !canEditSchema || !!gitLockReason,
    // A disabled row swallows pointer events, so the tooltip sits on a wrapper.
    wrapper: lockTooltip
      ? (element) => (
          <Tooltip content={lockTooltip}>
            <div>{element}</div>
          </Tooltip>
        )
      : undefined,
  });

  const exportCsv: DropdownMenuItem = {
    id: 'exportCsv',
    label: 'Export data as CSV',
    icon: <FileSpreadsheet />,
    onSelect: () => onAction('exportCsv', table),
    'data-cy': 'export-csv-option',
  };
  const deleteTable: Omit<DropdownMenuItem, 'disabled' | 'wrapper'> = {
    id: 'delete',
    label: 'Delete table',
    icon: <Trash2 />,
    destructive: true,
    onSelect: () => onAction('delete', table),
    'data-cy': 'delete-table-option',
  };
  // Git already has the drop, so deleting what is left is no schema change: neither Development nor the default branch
  // is required. A lapsed licence still locks it.
  const leftoverLockReason = editLockReason({ is_synced: false });

  const sections: DropdownMenuSection[] = [
    {
      id: 'table',
      items: [
        schemaItem({
          id: 'edit',
          label: 'Edit table',
          icon: <SquarePen />,
          onSelect: () => onAction('edit', table),
          'data-cy': 'rename-table-option',
        }),
        schemaItem({
          id: 'addColumn',
          label: 'Add new column',
          icon: <Columns3 />,
          onSelect: () => onAction('addColumn', table),
          'data-cy': 'add-new-column-option',
        }),
        {
          id: 'exportSchema',
          label: 'Export schema',
          icon: <FileDown />,
          onSelect: () => onAction('exportSchema', table),
          'data-cy': 'export-schema-option',
        },
        exportCsv,
      ],
    },
    {
      id: 'danger',
      items: [schemaItem(deleteTable)],
    },
  ];
  // Its schema is gone from development, so only the rows left above it can be read or deleted.
  const leftoverSections: DropdownMenuSection[] = [
    { id: 'table', items: [exportCsv] },
    { id: 'danger', items: [{ ...deleteTable, disabled: !canEditTjdb || !!leftoverLockReason }] },
  ];

  return (
    // The whole row opens the table. The inner button is what keyboard and screen reader users reach.
    <div
      data-cy={`${slug}-table`}
      // The menu is portalled, but React still bubbles its clicks to this row. Only clicks inside the row open the table.
      onClick={(event) => event.currentTarget.contains(event.target as Node) && onSelect(table)}
      className={cn(
        'tw-group tw-relative tw-flex tw-h-8 tw-shrink-0 tw-cursor-pointer tw-items-center tw-gap-2 tw-rounded-md tw-py-[7px] tw-pl-2',
        'tw-transition-colors tw-duration-100 motion-reduce:tw-transition-none',
        // The "…" takes 2px from the row's edge while it shows, and the label gives up that room (Figma list item).
        'tw-pr-2 hover:tw-bg-interactive-hover hover:tw-pr-0.5 has-[:focus-visible]:tw-pr-0.5 has-[[data-state=open]]:tw-pr-0.5'
      )}
    >
      <button
        type="button"
        className={cn(
          'tw-flex tw-min-w-0 tw-cursor-pointer tw-items-center tw-gap-1.5 tw-rounded-sm tw-border-0',
          'tw-bg-transparent tw-p-0 tw-text-left tw-font-body-default tw-text-text-default',
          'focus-visible:tw-outline-none focus-visible:tw-ring-2 focus-visible:tw-ring-interactive-focus-outline'
        )}
      >
        {/* A pending table shows its sync dot where the table icon would be, so the status sits next to the name and never moves. */}
        {table.migration_sync ? (
          <MigrationSyncDot sync={table.migration_sync} />
        ) : (
          <Table2 aria-hidden className="tw-size-4 tw-shrink-0 tw-text-icon-default" />
        )}
        <TruncatingText text={name} data-cy={`${slug}-table-name`} />
      </button>
      {table.dropped_in_git && <Tag variant="warning">Dropped in git</Tag>}
      {isUnsynced && (
        // The apps dashboard's row icon, sized down to the data sources list's 24px to fit the 32px row.
        <Tooltip content={syncIconHovered ? 'Click to push table to git' : 'Table not synced in remote git'}>
          <button
            type="button"
            aria-label={`Push ${table.table_name} to git`}
            data-cy="tjdb-unsynced-badge"
            onMouseEnter={() => setSyncIconHovered(true)}
            onMouseLeave={() => setSyncIconHovered(false)}
            onClick={(event) => {
              event.stopPropagation();
              setPushModalOpen(true);
            }}
            className="tw-flex tw-size-6 tw-shrink-0 tw-cursor-pointer tw-items-center tw-justify-center tw-rounded-sm tw-border-0 tw-bg-transparent tw-p-0 tw-transition-colors tw-duration-150 hover:tw-bg-button-danger-secondary-hover focus-visible:tw-outline-none focus-visible:tw-ring-2 focus-visible:tw-ring-interactive-focus-outline motion-reduce:tw-transition-none"
          >
            <RefreshCcw aria-hidden size={14} className="tw-text-icon-danger" />
          </button>
        </Tooltip>
      )}
      <DropdownMenu
        side="bottom"
        align="start"
        classes={MENU_CLASSES}
        sections={table.dropped_in_git ? leftoverSections : sections}
        trigger={
          <Button
            variant="ghost"
            size="small"
            iconOnly
            aria-label={`${table.table_name} actions`}
            data-cy="table-kebab-icon"
            // Opening a menu must not open the table: the menu works on this row, whatever table is open.
            onClick={(event) => event.stopPropagation()}
            className={cn(
              'tw-shrink-0',
              // Out of the flow (so no room reserved) until the row is hovered, keyboard-focused or its menu is open. Not display:none:
              // the menu stays mounted for its exit animation and anchors to this button, which must keep its box or the menu jumps
              // to the page corner. A click focuses the row's button but is not :focus-visible, so a clicked row does not keep the "…".
              // ml-auto pushes it to the row's right edge now that the name and sync dot sit together on the left.
              'tw-ml-auto tw-pointer-events-none tw-absolute tw-right-0.5 tw-scale-90 tw-opacity-0',
              // Compositor-only (opacity + transform): the "…" fades and scales in; a press scales it to 0.96.
              'tw-transition-[opacity,transform,background-color] tw-duration-150 tw-ease-out active:tw-scale-[0.96] motion-reduce:tw-transition-none',
              'group-hover:tw-pointer-events-auto group-hover:tw-static group-hover:tw-scale-100 group-hover:tw-opacity-100',
              'group-has-[:focus-visible]:tw-pointer-events-auto group-has-[:focus-visible]:tw-static group-has-[:focus-visible]:tw-scale-100 group-has-[:focus-visible]:tw-opacity-100',
              'data-[state=open]:tw-pointer-events-auto data-[state=open]:tw-static data-[state=open]:tw-scale-100 data-[state=open]:tw-opacity-100'
            )}
          >
            <EllipsisVertical />
          </Button>
        }
      />
      {isUnsynced && pushModalOpen && (
        <PushAppsModal
          show={pushModalOpen}
          onClose={() => setPushModalOpen(false)}
          resourceType="tooljetdb"
          resourceName={table.table_name}
          onSuccess={() => setPushModalOpen(false)}
        />
      )}
    </div>
  );
}
