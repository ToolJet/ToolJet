import React from 'react';
import { LayoutTemplate, Workflow, ToyBrick } from 'lucide-react';

import { authenticationService } from '@/_services/authentication.service';
import { canEditModule } from '@/modules/Modules/helpers/modulePermissions';

import type { AppItem } from './dummyData/types';

export const appTypeToDisplayNameMapping = {
  'front-end': 'app',
  module: 'module',
  workflow: 'workflow',
} as const;

export type TAppType = keyof typeof appTypeToDisplayNameMapping;

export const searchPlaceholderByAppType: Record<TAppType, string> = {
  'front-end': 'Search for apps and folders',
  module: 'Search for modules and folders',
  workflow: 'Search for workflows and folders',
};

// Page sizes the grid view requests from `/v2/apps`.
// End users can't edit, so the dashboard shows them when they last viewed an item instead of when it was edited.
export const isEndUser = (role?: { name?: string } | null): boolean => role?.name === 'end-user';

export const ROOT_PAGE_SIZE = 50;
export const FOLDER_PAGE_SIZE = 20;

type TStaticContentMappingByAppType = {
  [key in TAppType]: {
    title: string;
    description: string;
    emptyState: {
      icon: React.ReactNode;
      title: string;
      description: string;
    };
    /** Copy for end users, who see only what is shared with them. */
    endUser?: { description: string; emptyState: { title: string; description: string } };
  };
};

export const staticContentMappingByAppType: TStaticContentMappingByAppType = {
  'front-end': {
    title: 'Applications',
    description: 'Build, organize, and manage the applications in your workspace.',
    emptyState: {
      icon: <LayoutTemplate size={20} />,
      title: 'Build your first app',
      description: 'Start from a blank canvas or describe what you\nneed, and let ToolJet build it for you.',
    },
    endUser: {
      description: 'Apps shared with you in this workspace',
      emptyState: { title: 'No apps yet', description: 'Apps your team shares with you will show up here' },
    },
  },
  module: {
    title: 'Modules',
    description: 'Create, reuse, and manage modules across the applications in your workspace.',
    emptyState: {
      icon: <ToyBrick size={20} />,
      title: 'Create your first module',
      description: 'Reuse UI and logic across your apps.\nCreate a module from scratch or with AI.',
    },
  },
  workflow: {
    title: 'Workflows',
    description: 'Build, automate, and manage the workflows in your workspace.',
    emptyState: {
      icon: <Workflow size={20} />,
      title: 'Create your first workflow',
      description: 'Automate tasks and connect your tools.\nStart from scratch or build with AI.',
    },
    endUser: {
      description: 'Workflows shared with you in this workspace',
      emptyState: {
        title: 'No workflows yet',
        description: 'Workflows your team shares with you will show up here',
      },
    },
  },
} as const;

// appType → the snake_case prefix its folder-permission session fields use
// (folder_create, workflow_folder_create, module_folder_create, ...).
// Add an entry here (not another ternary) when a new folder-owning app type is introduced.
const FOLDER_TYPE_PREFIX_BY_APP_TYPE = {
  workflow: 'workflow_',
  module: 'module_',
} as const;

export const hasFolderOperationPermission = (
  userPermissions: { [key: string]: boolean },
  appType: Exclude<TAppType, 'front-end'>,
  action: 'create' | 'delete'
) => {
  const prefix = FOLDER_TYPE_PREFIX_BY_APP_TYPE[appType] ?? '';
  return userPermissions?.[`${prefix}folder_${action}`];
};

export const MAX_APP_NAME_LENGTH = 100;

// Whether the current user may create an app of this type (also gates duplicating one).
export const hasCreatePermissionForAppType = (appType: TAppType): boolean => {
  const {
    role,
    admin: isAdmin,
    super_admin: isSuperAdmin,
    user_permissions: userPermissions,
    module_group_permissions: moduleGroupPermissions,
  } = authenticationService.currentSessionValue;

  if (isSuperAdmin) return true;

  switch (appType) {
    case 'front-end':
      return Boolean(userPermissions?.app_create);
    case 'module':
      if (isAdmin) return true;
      // Without module group permissions (CE) every builder can create modules.
      return moduleGroupPermissions ? Boolean(userPermissions?.module_create) : role?.name === 'builder';
    case 'workflow':
      return Boolean(isAdmin || userPermissions?.workflow_create);
    default:
      return false;
  }
};

// Whether the current user may open this app or module. Mirrors the `read` branch of HomePage.canUserPerform.
export const canReadApp = (app: Pick<AppItem, 'id' | 'owner'>, appType: TAppType): boolean => {
  const session = authenticationService.currentSessionValue;
  if (!session) return false;
  if (session.super_admin) return true;

  const isOwner = app.owner?.id != null && app.owner.id === session.current_user?.id;

  if (appType === 'front-end') {
    const perms = session.app_group_permissions;
    return Boolean(
      isOwner ||
      perms?.is_all_editable ||
      perms?.editable_apps_id?.includes(app.id) ||
      perms?.is_all_viewable ||
      perms?.viewable_apps_id?.includes(app.id)
    );
  }

  if (appType === 'module') {
    if (session.admin) return true;
    const perms = session.module_group_permissions;
    // Without module group permissions (CE) every builder has full module access.
    if (!perms) return session.role?.name === 'builder';
    return Boolean(
      isOwner ||
      canEditModule(session, app.id, app.owner?.id) ||
      perms.is_all_viewable ||
      perms.viewable_apps_id?.includes(app.id)
    );
  }

  return false;
};

export function canUserPerformWorkflowAction(app = {} as { id?: string }) {
  const { user_permissions, workflow_group_permissions, super_admin, admin } =
    authenticationService.currentSessionValue;

  if (super_admin)
    return {
      hasCreatePermission: true,
      hasUpdatePermission: true,
      hasDeletePermission: true,
      hasReadPermission: true,
      hasViewPermission: true,
    };

  const canCreate = admin || user_permissions?.workflow_create;
  const canUpdate =
    workflow_group_permissions?.is_all_editable || workflow_group_permissions?.editable_workflows_id?.includes(app?.id);
  const canExecute =
    canUpdate ||
    workflow_group_permissions?.is_all_executable ||
    workflow_group_permissions?.executable_workflows_id?.includes(app?.id);
  const canDelete = user_permissions?.workflow_delete || admin;

  return {
    hasCreatePermission: canCreate,
    hasUpdatePermission: canUpdate,
    hasDeletePermission: canDelete,
    hasReadPermission: canCreate || canUpdate || canDelete || canExecute,
    hasViewPermission:
      canCreate ||
      canUpdate ||
      canDelete ||
      canExecute ||
      workflow_group_permissions?.editable_workflows_id?.length > 0 ||
      workflow_group_permissions?.executable_workflows_id?.length > 0,
  };
}

export const isWorkspaceBranchLocked = ({ isInitialized, orgGitConfig, currentBranch, app }) => {
  // Unsynced apps (pre-git or not yet pushed) are always mutable, even on master
  const isUnsyncedApp = app?.git?.version_synced === false;

  if (!isInitialized || !orgGitConfig || isUnsyncedApp) return false;

  const isBranchingEnabled = orgGitConfig?.is_branching_enabled || orgGitConfig?.isBranchingEnabled;
  const isDefault = currentBranch?.is_default || currentBranch?.isDefault;

  return Boolean(isBranchingEnabled && isDefault);
};
