import { isSuperAdmin } from '@helpers/utils.helper';
import { User } from '@entities/user.entity';
import { MODULES } from '@modules/app/constants/modules';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { UserPermissions } from '@modules/ability/types';
import { APP_TYPES } from '@modules/apps/constants';
import { PERMISSION_RESOURCE_BY_APP_TYPE, viewableAppIdsV2 } from '@modules/apps/ability/v2-visibility';
import { FOLDER_RESOURCE_TYPE_BY_APP_TYPE } from '@modules/folder-apps/ability';

/**
 * The folders of one type a caller may see: any listed id, any they created, or any holding an app they
 * can view (`appIds` null = any app). Mirrors `FolderAppsService.filterFoldersByPermissions`.
 */
export interface FolderScopeV2 {
  folderIds: string[];
  createdBy: string | null;
  appIds: string[] | null;
}

/** null when the caller may see every folder of `type`. */
export function folderScopeV2(permissions: UserPermissions, type: APP_TYPES, userId: string): FolderScopeV2 | null {
  if (permissions.isAdmin || permissions.isSuperAdmin) return null;
  const appIds = viewableAppIdsV2(permissions, type);
  if (permissions.isEndUser) return { folderIds: [], createdBy: null, appIds };

  const folders = permissions[FOLDER_RESOURCE_TYPE_BY_APP_TYPE[type] ?? MODULES.FOLDER];
  if (!folders || folders.isAllEditable || folders.isAllEditApps || folders.isAllViewable) return null;
  return {
    folderIds: [
      ...new Set([
        ...(folders.editableFoldersId ?? []),
        ...(folders.editAppsInFoldersId ?? []),
        ...(folders.viewableFoldersId ?? []),
      ]),
    ],
    createdBy: userId,
    appIds,
  };
}

// Leaves the resolved permissions on `holder` so the ability factory can reuse them.
export async function loadFolderScopeV2(
  abilityService: AbilityService,
  user: User,
  workspaceId: string,
  type: APP_TYPES,
  holder: { tj_user_permissions?: UserPermissions } = {}
): Promise<FolderScopeV2 | null> {
  if (isSuperAdmin(user)) return null;
  holder.tj_user_permissions ??= await abilityService.resourceActionsPermission(user, {
    organizationId: workspaceId,
    resources: [
      { resource: PERMISSION_RESOURCE_BY_APP_TYPE[type] },
      { resource: FOLDER_RESOURCE_TYPE_BY_APP_TYPE[type] ?? MODULES.FOLDER },
    ],
  });
  return folderScopeV2(holder.tj_user_permissions, type, user.id);
}
