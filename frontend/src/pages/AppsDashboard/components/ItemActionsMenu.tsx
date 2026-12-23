import React from 'react';
import {
  AppWindow,
  ChartColumn,
  Copy,
  EllipsisVertical,
  FileUp,
  FolderInput,
  FolderOutput,
  Network,
  PencilRuler,
  Pin,
  PinOff,
  Trash2,
} from 'lucide-react';
import { capitalize } from 'lodash';
import { toast } from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';

import { cn } from '@/lib/utils';
import { authenticationService } from '@/_services/authentication.service';
import { getPrivateRoute } from '@/_helpers/routes';
import { getFolderGroupPermissions } from '@/HomePage/helper';
import { fetchEdition } from '@/modules/common/helpers/utils';
import { useIsPinning, usePinResources, useUnpinResource } from '@/_services/hooks/appsServiceHooks';
import { useAppsStore } from '@/_stores/appsStore';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { Button } from '@/components/ui/Button/Button';
import DropdownMenu from '@/components/ui/Rocket/DropdownMenu';

import type { ItemKindWithDetails } from '../types';
import { AppDialogType, FolderDialogType } from '@/_stores/types/appsStore';
import { appTypeToDisplayNameMapping, hasCreatePermissionForAppType } from '../helper';
import { useIsModulesLocked } from '../hooks/useIsModulesLocked';
import { useIsWorkspaceBranchLocked } from '../hooks/useIsWorkspaceBranchLocked';
import { getItemNoun } from '../items';

import type { IWorkspaceBranchesStore } from '@/_stores/types/workspaceBranchesStore';

// Hidden until the row is hovered, holds keyboard focus (so Tab can reach them) or has its actions menu open.
const REVEAL_ON_ROW_HOVER_CLASS =
  'group-hover:tw-flex group-focus-within:tw-flex group-has-[[data-state=open]]:tw-flex';
const MENU_ICON_SIZE = 14;
// Figma menu/action: 156px wide, 8px radius, elevation 300.
// `data-[state=closed]:tw-hidden` skips the exit animation: the card's action row (the anchor) collapses on close,
// and the menu would otherwise jump to the top-left while it fades out.
const ROW_MENU_CLASSES = {
  content: 'tw-w-44 tw-rounded-lg tw-shadow-[shadow:var(--elevation-300-box-shadow)] data-[state=closed]:tw-hidden',
  group: 'tw-p-2',
};

const checkIsBranchLocked = ({ currentBranch, orgGitConfig, isInitialized }) => {
  if (!isInitialized || !orgGitConfig) return false;

  const isBranchingEnabled = orgGitConfig?.is_branching_enabled || orgGitConfig?.isBranchingEnabled;
  const isDefault = currentBranch?.is_default || currentBranch?.isDefault;
  return !!(isBranchingEnabled && isDefault);
};

// Sits beside the name; REVEAL_ON_ROW_HOVER_CLASS keeps it shown while open so the menu keeps its anchor.
export default function ItemActionsMenu({ appType, itemKind, itemDetails }: ItemKindWithDetails) {
  const navigate = useNavigate();
  const setAppDialogState = useAppsStore((state) => state.setAppDialogState);
  const setFolderDialogState = useAppsStore((state) => state.setFolderDialogState);
  const toggleSwitchBranchModal = useAppsStore((state) => state.toggleSwitchBranchModal);

  const { mutate: pinResources } = usePinResources();
  const { mutate: unpinResource } = useUnpinResource();
  const isPinning = useIsPinning(itemDetails.id);
  const isModulesLocked = useIsModulesLocked(appType);
  // An expired git-sync license makes apps read-only; folders aren't git-synced, so they keep their menu.
  const { isGitSyncLicenseLocked } = useIsWorkspaceBranchLocked();
  const isMenuLocked = isModulesLocked || (itemKind === 'app' && isGitSyncLicenseLocked);

  const orgGitConfig = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.orgGitConfig);
  const isInitialized = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.isInitialized);
  const currentBranch = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.currentBranch);

  const isBranchLocked = checkIsBranchLocked({ currentBranch, orgGitConfig, isInitialized });

  const handleFolderActionClick = (actionName: FolderDialogType) => () => {
    const payload = {
      type: actionName,
      folderDetails: {
        id: itemKind === 'app' ? (itemDetails.folder?.id ?? '') : itemDetails.id,
        name: itemKind === 'app' ? (itemDetails.folder?.name ?? '') : itemDetails.name,
      },
      appDetails: itemKind === 'app' ? itemDetails : null,
    };

    // Moving a synced app in or out of a folder is refused on the locked branch, so the user switches first.
    const needsSwitchBranchForFolderMove = isBranchLocked && itemKind === 'app' && !!itemDetails.git?.synced;
    const isFolderMove = actionName === 'add-to-folder' || actionName === 'remove-app-from-folder';

    if (isFolderMove && needsSwitchBranchForFolderMove) {
      toggleSwitchBranchModal({ open: true, postSwitchFolderDialog: payload });
      return;
    }

    setFolderDialogState(payload);
  };

  const handleAppActionClick = (actionName: AppDialogType) => () => {
    const payload = {
      type: actionName,
      appDetails:
        actionName === 'duplicate'
          ? { ...itemDetails, name: itemDetails?.name ? `${itemDetails.name.slice(0, 95)}_Copy` : '' }
          : itemDetails,
    };

    const showSwitchBranchModal = isBranchLocked && itemKind === 'app' && itemDetails.git?.version_synced === true;

    if (showSwitchBranchModal) {
      switch (actionName) {
        case 'rename':
        case 'delete':
        case 'change-icon':
        case 'duplicate': {
          toggleSwitchBranchModal({
            open: true,
            postSwitchActionDetails: payload,
          });
          return;
        }
        default:
          return;
      }
    }

    setAppDialogState(payload);
  };

  // A stub app's contents are still being pulled from Git, so there is nothing to export yet.
  const handleExportClick = () => {
    if (itemKind === 'app' && itemDetails.git?.stub) {
      const appTypeToDisplayName = appTypeToDisplayNameMapping[appType];

      toast.error(
        `${capitalize(appTypeToDisplayName)} contents are still syncing from Git. Open the ${appTypeToDisplayName} to finish loading, then try again.`,
        { position: 'top-center' }
      );
      return;
    }

    handleAppActionClick('export')();
  };

  // Same entry as the data source list's row menu; the pin button on the row only shows once pinned or on hover.
  const canPin = !!itemDetails.actions?.pin;
  const isPinned = !!itemDetails.pinned;
  const pinNoun = getItemNoun(itemKind, appType);
  const pinItem = canPin && {
    id: 'pin',
    label: `${isPinned ? 'Unpin' : 'Pin'} ${pinNoun}`,
    disabled: isPinning,
    icon: isPinned ? <PinOff size={MENU_ICON_SIZE} /> : <Pin size={MENU_ICON_SIZE} />,
    onSelect: () =>
      isPinned
        ? unpinResource({ resourceType: itemKind, resourceId: itemDetails.id, appType })
        : pinResources({ resourceType: itemKind, resourceIds: [itemDetails.id], appType }),
  };

  const edition = fetchEdition();
  const canEditApp = itemKind === 'app' && itemDetails.actions.edit;
  const canDeleteApp = itemKind === 'app' && itemDetails.actions.delete;
  const canCreateApp = itemKind === 'app' && hasCreatePermissionForAppType(appType);

  // Folder actions stay hidden while the branch is locked, as they were disabled before.
  const canRenameFolder = itemKind === 'folder' && !isBranchLocked && itemDetails.actions.rename;
  const canDeleteFolder = itemKind === 'folder' && !isBranchLocked && itemDetails.actions.delete;

  // Same gates as the legacy AppMenu's canAddAppToFolder / canRemoveFromFolder. Not covered yet: folders the user
  // owns, since an app row carries no folder owner (only `{ id, name }`).
  const session = authenticationService.currentSessionValue;
  const folderGroupPermissions = getFolderGroupPermissions(session, appType);
  const isAdmin = !!(session?.admin || session?.super_admin);

  const canMoveToFolder =
    canEditApp &&
    (isAdmin ||
      !!folderGroupPermissions?.is_all_editable ||
      (folderGroupPermissions?.editable_folders_id?.length ?? 0) > 0);
  const canRemoveFromFolder =
    canEditApp &&
    !!itemDetails.folder?.id &&
    (isAdmin ||
      !!folderGroupPermissions?.is_all_editable ||
      !!folderGroupPermissions?.editable_folders_id?.includes(itemDetails.folder.id));

  const canViewUsageAnalytics =
    itemKind === 'app' &&
    appType === 'front-end' &&
    ['ee', 'cloud'].includes(edition) &&
    !!authenticationService.currentSessionValue?.admin &&
    !!itemDetails.released_version;

  const MENU_ITEMS = {
    app: [
      pinItem,
      canEditApp && {
        id: 'rename',
        label: `Rename ${appTypeToDisplayNameMapping[appType]}`,
        icon: <AppWindow size={MENU_ICON_SIZE} />,
        onSelect: handleAppActionClick('rename'),
      },
      canEditApp && {
        id: 'customize-icon',
        label: 'Customize icon',
        icon: <PencilRuler size={MENU_ICON_SIZE} />,
        onSelect: handleAppActionClick('change-icon'),
      },
      canViewUsageAnalytics && {
        id: 'usage-analytics',
        label: 'View analytics',
        icon: <ChartColumn size={MENU_ICON_SIZE} />,
        onSelect: () => navigate(getPrivateRoute('usage_analytics_app', { appId: itemDetails.id })),
      },
      canEditApp &&
        canCreateApp &&
        appType !== 'workflow' && {
          id: 'duplicate',
          label: `Duplicate ${appTypeToDisplayNameMapping[appType]}`,
          icon: <Copy size={MENU_ICON_SIZE} />,
          onSelect: handleAppActionClick('duplicate'),
        },
      canRemoveFromFolder && {
        id: 'remove-from-folder',
        label: 'Remove from folder',
        icon: <FolderOutput size={MENU_ICON_SIZE} />,
        onSelect: handleFolderActionClick('remove-app-from-folder'),
      },
      canMoveToFolder && {
        id: 'move',
        label: 'Move to folder',
        icon: <FolderInput size={MENU_ICON_SIZE} />,
        onSelect: handleFolderActionClick('add-to-folder'),
      },
      canEditApp &&
        canCreateApp && {
          id: 'export',
          label: `Export ${appTypeToDisplayNameMapping[appType]}`,
          icon: <FileUp size={MENU_ICON_SIZE} />,
          onSelect: handleExportClick,
        },
      // Read-only, so it skips the locked-branch switch; the server limits it to users who can edit the module.
      appType === 'module' &&
        canEditApp && {
          id: 'view-dependencies',
          label: 'View dependencies',
          icon: <Network size={MENU_ICON_SIZE} />,
          onSelect: () => setAppDialogState({ type: 'view-dependencies', appDetails: itemDetails }, true),
        },
      canDeleteApp && {
        id: 'delete',
        label: `Delete ${appTypeToDisplayNameMapping[appType]}`,
        icon: <Trash2 size={MENU_ICON_SIZE} />,
        destructive: true,
        onSelect: handleAppActionClick('delete'),
      },
    ],
    folder: [
      pinItem,
      canRenameFolder && {
        id: 'rename',
        label: 'Rename folder',
        icon: <AppWindow size={MENU_ICON_SIZE} />,
        onSelect: handleFolderActionClick('rename-folder'),
      },
      canDeleteFolder && {
        id: 'delete',
        label: 'Delete folder',
        icon: <Trash2 size={MENU_ICON_SIZE} />,
        destructive: true,
        onSelect: handleFolderActionClick('delete-folder'),
      },
    ],
  };

  // `filter(Boolean)` doesn't narrow away `false`, so the guard does.
  const items = MENU_ITEMS[itemKind].filter((item): item is Exclude<typeof item, false> => Boolean(item));
  // An app the user can't act on has nothing to open, so the trigger is dropped too.
  if (items.length === 0) return null;

  const trigger = (
    <Button
      iconOnly
      size="medium"
      variant="outline"
      aria-label={`More actions for ${itemDetails.name}`}
      disabled={isMenuLocked}
      className={`tw-hidden ${REVEAL_ON_ROW_HOVER_CLASS}`}
    >
      <EllipsisVertical size={14} className={cn('tw-text-icon-strong', { 'tw-text-icon-disabled': isMenuLocked })} />
    </Button>
  );

  // No menu is mounted while locked, so removing `disabled` in the DOM can't open it (the trigger alone isn't enough).
  if (isMenuLocked) return trigger;

  return (
    <DropdownMenu align="end" classes={ROW_MENU_CLASSES} sections={[{ id: 'actions', items }]} trigger={trigger} />
  );
}
