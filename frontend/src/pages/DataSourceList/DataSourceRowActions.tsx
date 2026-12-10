import React from 'react';
import { useNavigate } from 'react-router-dom';
import { EllipsisVertical, FolderInput, FolderOutput, Pin, PinOff, SquarePen, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/Button/Button';
import {
  useIsPinningDataSource,
  usePinDataSourceResources,
  useUnpinDataSourceResource,
} from '@/_services/globalDatasource.mutations';
import { useDataSourcesDashboardStore } from '@/_stores/dataSourcesDashboardStore';
import { useLicenseStore } from '@/_stores/licenseStore';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { appendBranchName } from '@/_helpers/active-branch';
import { isGitSyncLicenseInvalid } from '@/_helpers/gitSyncLicense';
import { getWorkspaceId } from '@/_helpers/utils';
import { DATA_SOURCE_TYPE } from '@/_helpers/constants';
import { useIsWorkspaceBranchLocked } from '@/pages/AppsDashboard/hooks/useIsWorkspaceBranchLocked';
import DropdownMenu from '@/components/ui/Rocket/DropdownMenu';

import type { ILicenseStore } from '@/_stores/types/licenseStore';
import type { IWorkspaceBranchesStore } from '@/_stores/types/workspaceBranchesStore';
import type { DataSourceListItem } from '@/_services/types/globalDatasource.types';

const MENU_ICON_SIZE = 14;
// Hidden until the row is hovered, holds keyboard focus (so Tab can reach them) or has its actions menu open.
export const REVEAL_ON_ROW_HOVER_CLASS =
  'group-hover:tw-flex group-focus-within:tw-flex group-has-[[data-state=open]]:tw-flex';
// Figma 5084-89845: 156px wide, 8px radius, elevation 300.
const ROW_MENU_CLASSES = {
  content: 'tw-w-44 tw-rounded-lg tw-shadow-[shadow:var(--elevation-300-box-shadow)]',
  group: 'tw-p-2',
};

interface DataSourceRowActionsProps {
  item: DataSourceListItem;
}

export default function DataSourceRowActions({ item }: DataSourceRowActionsProps) {
  const navigate = useNavigate();

  const setFolderDialogState = useDataSourcesDashboardStore((state) => state.setFolderDialogState);
  const setDataSourceDeleteTarget = useDataSourcesDashboardStore((state) => state.setDataSourceDeleteTarget);
  const setDataSourceRemoveTarget = useDataSourcesDashboardStore((state) => state.setDataSourceRemoveTarget);
  const setDataSourceMoveTarget = useDataSourcesDashboardStore((state) => state.setDataSourceMoveTarget);

  const featureAccess = useLicenseStore((state: ILicenseStore) => state.featureAccess);
  const isGitSyncConfigured = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.isGitSyncConfigured);

  const { isBranchLocked } = useIsWorkspaceBranchLocked();

  const { mutate: pinResources } = usePinDataSourceResources();
  const { mutate: unpinResource } = useUnpinDataSourceResource();
  const isPinning = useIsPinningDataSource(item.id);

  // Git configured but the license expired/invalid: data sources are read-only, so they can't be opened.
  const isGitLicenseLocked = isGitSyncConfigured && isGitSyncLicenseInvalid(featureAccess);

  const openDataSource = () => {
    if (isGitLicenseLocked) return;
    navigate(appendBranchName(`/${getWorkspaceId()}/data-sources/${item.id}`));
  };

  const openFolderDialog = (type: 'rename-folder' | 'delete-folder') => () =>
    setFolderDialogState({ type, folderDetails: { id: item.id, name: item.name } });

  const openDataSourceDeleteFlow = () => {
    if (item.kind !== 'data_source') return;
    // Only an explicit `false` counts as unsynced, as in the old list.
    setDataSourceDeleteTarget({ id: item.id, name: item.name, isSynced: item.is_synced !== false });
  };

  const folderOfDataSource = item.kind === 'data_source' ? item.folder : null;
  // As the selection bar: folder moves are refused on a locked default branch, and read-only under an invalid git license.
  const isFolderActionDisabled = isBranchLocked || isGitLicenseLocked;

  const openMoveDialog = () => {
    if (item.kind !== 'data_source') return;

    setDataSourceMoveTarget({
      id: item.id,
      name: item.name,
      folderId: folderOfDataSource?.id ?? null,
      folderName: folderOfDataSource?.name ?? null,
    });
  };

  const openRemoveFromFolderDialog = () => {
    if (!folderOfDataSource) return;

    setDataSourceRemoveTarget({
      id: item.id,
      name: item.name,
      folderId: folderOfDataSource.id,
      folderName: folderOfDataSource.name,
    });
  };

  const handleTogglePin = () => {
    if (item.pinned) unpinResource({ resourceType: item.kind, resourceId: item.id });
    else pinResources({ resourceType: item.kind, resourceIds: [item.id] });
  };

  const canRenameFolder = item.kind === 'folder' && item.actions.rename;

  const canEditDataSource = item.kind === 'data_source' && item.actions.edit;

  const canPinItem = item.actions.pin;
  const canDeleteItem = item.actions.delete;

  const isFolder = item.kind === 'folder';
  const noun = isFolder ? 'folder' : 'data source';
  const PinIcon = item.pinned ? PinOff : Pin;

  const allMenuItems = [
    canPinItem && {
      id: 'pin',
      label: `${item.pinned ? 'Unpin' : 'Pin'} ${noun}`,
      icon: <PinIcon size={MENU_ICON_SIZE} />,
      disabled: isPinning,
      onSelect: handleTogglePin,
    },
    canRenameFolder && {
      id: 'rename',
      label: 'Rename folder',
      icon: <SquarePen size={MENU_ICON_SIZE} />,
      onSelect: openFolderDialog('rename-folder'),
    },
    !isFolder && {
      id: 'move-to-folder',
      label: 'Move to folder',
      icon: <FolderInput size={MENU_ICON_SIZE} />,
      disabled: isFolderActionDisabled,
      onSelect: openMoveDialog,
    },
    !!folderOfDataSource && {
      id: 'remove-from-folder',
      label: 'Remove from folder',
      icon: <FolderOutput size={MENU_ICON_SIZE} />,
      disabled: isFolderActionDisabled,
      onSelect: openRemoveFromFolderDialog,
    },
    canDeleteItem && {
      id: 'delete',
      label: `Delete ${noun}`,
      icon: <Trash2 size={MENU_ICON_SIZE} />,
      destructive: true,
      onSelect: isFolder ? openFolderDialog('delete-folder') : openDataSourceDeleteFlow,
    },
  ];

  // Drop hidden entries; the type guard narrows the array to real items only.
  const isVisibleMenuItem = (menuItem: (typeof allMenuItems)[number]): menuItem is Exclude<typeof menuItem, false> =>
    Boolean(menuItem);
  const menuItems = allMenuItems.filter(isVisibleMenuItem);

  return (
    <div className="tw-ml-auto tw-flex tw-shrink-0 tw-items-center tw-gap-2 tw-pl-2">
      {!isFolder && (
        <Button
          variant="secondary"
          size="medium"
          aria-label={`Edit ${item.name}`}
          className={`tw-hidden ${REVEAL_ON_ROW_HOVER_CLASS}`}
          disabled={isGitLicenseLocked}
          onClick={openDataSource}
          {...(canEditDataSource && { isLucid: true, leadingIcon: 'square-pen' })}
        >
          {canEditDataSource ? 'Edit' : 'View'}
        </Button>
      )}

      {menuItems.length > 0 && (
        <DropdownMenu
          align="end"
          classes={ROW_MENU_CLASSES}
          sections={[{ id: 'actions', items: menuItems }]}
          trigger={
            <Button
              iconOnly
              size="medium"
              variant="outline"
              aria-label={`More actions for ${item.name}`}
              className={`tw-hidden ${REVEAL_ON_ROW_HOVER_CLASS}`}
            >
              <EllipsisVertical size={14} className="tw-text-icon-strong" />
            </Button>
          }
        />
      )}
    </div>
  );
}
