import React, { useState } from 'react';
import { Columns3, EllipsisVertical, FileDown, FileSpreadsheet, SquarePen, Table2, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import SolidIcon from '@/_ui/Icon/SolidIcons';
import { Button } from '@/components/ui/Rocket/Button/Button';
import DropdownMenu, { type DropdownMenuItem, type DropdownMenuSection } from '@/components/ui/Rocket/DropdownMenu';
import Tooltip from '@/components/ui/Rocket/Tooltip';
import { TruncatingText } from '@/components/ui/Rocket/TruncatingText/TruncatingText';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { PushAppsModal as UntypedPushAppsModal } from '@ee/modules/Appbuilder/components/GitSyncManager/PushAppsModal';
import type { IWorkspaceBranchesStore } from '@/_stores/types/workspaceBranchesStore';
import { SCHEMA_ENV_TOOLTIP } from '../constants';
import type { TjdbTable } from '../TooljetDatabaseContext';
import { MigrationSyncDot } from './MigrationSyncDot';

export type TableRowAction = 'edit' | 'addColumn' | 'exportSchema' | 'exportCsv' | 'delete';

export interface TableRowProps {
  table: TjdbTable;
  onSelect: (table: TjdbTable) => void;
  onAction: (action: TableRowAction, table: TjdbTable) => void;
  canEditTjdb: boolean;
  canEditSchema: boolean;
}

interface PushTableModalProps {
  show: boolean;
  onClose: () => void;
  resourceType: 'tooljetdb';
  resourceName: string;
  onSuccess: () => void;
}

// Untyped EE JS: TS infers every prop as required, but a table push uses only these. Undefined on CE, where `@ee/`
// resolves to an empty module.
const PushAppsModal = UntypedPushAppsModal as React.ComponentType<PushTableModalProps> | undefined;

// Figma menu: 8px of padding round 32px rows, 180px wide. The group's 4px plus the content's 4px make the 8px.
const MENU_CLASSES = { content: 'tw-w-[196px] tw-py-1', group: 'tw-px-2 tw-py-1' };

export function TableRow({ table, onSelect, onAction, canEditTjdb, canEditSchema }: TableRowProps) {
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
    isOnDefaultBranch &&
    !isMultiBranchingEnabled &&
    table.is_synced === false;
  const slug = String(table.table_name).toLowerCase().replace(/\s+/g, '-');
  // A schema action is blocked either for lack of the TJDB permission (no tooltip) or because the user is not on
  // Development (tooltip). Only the environment block explains itself.
  const blockedByEnvironment = canEditTjdb && !canEditSchema;

  const schemaItem = (item: Omit<DropdownMenuItem, 'disabled' | 'wrapper'>): DropdownMenuItem => ({
    ...item,
    disabled: !canEditSchema,
    // A disabled row swallows pointer events, so the tooltip sits on a wrapper.
    wrapper: blockedByEnvironment
      ? (element) => (
          <Tooltip content={SCHEMA_ENV_TOOLTIP}>
            <div>{element}</div>
          </Tooltip>
        )
      : undefined,
  });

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
        {
          id: 'exportCsv',
          label: 'Export data as CSV',
          icon: <FileSpreadsheet />,
          onSelect: () => onAction('exportCsv', table),
          'data-cy': 'export-csv-option',
        },
      ],
    },
    {
      id: 'danger',
      items: [
        schemaItem({
          id: 'delete',
          label: 'Delete table',
          icon: <Trash2 />,
          destructive: true,
          onSelect: () => onAction('delete', table),
          'data-cy': 'delete-table-option',
        }),
      ],
    },
  ];

  return (
    // The whole row opens the table. The inner button is what keyboard and screen reader users reach.
    <div
      data-cy={`${slug}-table`}
      // The menu is portalled, but React still bubbles its clicks to this row. Only clicks inside the row open the table.
      onClick={(event) => event.currentTarget.contains(event.target as Node) && onSelect(table)}
      className={cn(
        'tw-group tw-flex tw-h-8 tw-shrink-0 tw-cursor-pointer tw-items-center tw-gap-2 tw-rounded-md tw-py-[7px] tw-pl-2',
        // The "…" takes 2px from the row's edge while it shows, and the label gives up that room (Figma list item).
        'tw-pr-2 hover:tw-bg-interactive-hover hover:tw-pr-0.5 has-[:focus-visible]:tw-pr-0.5 has-[[data-state=open]]:tw-pr-0.5'
      )}
    >
      <button
        type="button"
        className={cn(
          'tw-flex tw-min-w-0 tw-flex-1 tw-cursor-pointer tw-items-center tw-gap-1.5 tw-rounded-sm tw-border-0',
          'tw-bg-transparent tw-p-0 tw-text-left tw-font-body-default tw-text-text-default',
          'focus-visible:tw-outline-none focus-visible:tw-ring-2 focus-visible:tw-ring-interactive-focus-outline'
        )}
      >
        <Table2 aria-hidden className="tw-size-4 tw-shrink-0 tw-text-icon-default" />
        <TruncatingText text={table.table_name} data-cy={`${slug}-table-name`} />
      </button>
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
            style={{
              width: '24px',
              height: '24px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: '4px',
              border: 0,
              padding: 0,
              flexShrink: 0,
              backgroundColor: syncIconHovered ? '#FFEEF0' : 'transparent',
              transition: 'background-color 0.15s',
              cursor: 'pointer',
            }}
          >
            <SolidIcon name="refresh" width="14" fill="#E54D2E" />
          </button>
        </Tooltip>
      )}
      <MigrationSyncDot sync={table.migration_sync} />
      <DropdownMenu
        side="bottom"
        align="start"
        classes={MENU_CLASSES}
        sections={sections}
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
              // Not rendered (so no room reserved) until the row is hovered, keyboard-focused or its menu is open. A click focuses the
              // row's button but is not :focus-visible, so a clicked row does not keep the "…" (there is no selected state).
              'tw-hidden group-hover:tw-inline-flex group-has-[:focus-visible]:tw-inline-flex data-[state=open]:tw-inline-flex'
            )}
          >
            <EllipsisVertical />
          </Button>
        }
      />
      {isUnsynced && pushModalOpen && PushAppsModal && (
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
