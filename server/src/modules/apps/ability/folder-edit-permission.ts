import { EntityManager } from 'typeorm';
import { User } from '@entities/user.entity';
import { FolderApp } from '@entities/folder_app.entity';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { MODULES } from '@modules/app/constants/modules';
import { APP_TYPES } from '../constants';

const FOLDER_RESOURCE_TYPE_BY_APP_TYPE: Partial<Record<APP_TYPES, MODULES>> = {
  [APP_TYPES.WORKFLOW]: MODULES.WORKFLOW_FOLDER,
  [APP_TYPES.MODULE]: MODULES.MODULE_FOLDER,
};

/**
 * Edit access granted through a folder: the user's group may edit the apps of a folder this app is in.
 * The editor grants it on top of the app ability, so everything that decides "may edit this app" must ask
 * this too. `user.organizationId` must be the app's workspace.
 */
export async function hasFolderEditPermission(
  abilityService: AbilityService,
  manager: EntityManager,
  appId: string,
  user: User,
  appType: APP_TYPES
): Promise<boolean> {
  const folderResource = FOLDER_RESOURCE_TYPE_BY_APP_TYPE[appType] ?? MODULES.FOLDER;
  const userPermissions = await abilityService.resourceActionsPermission(user, {
    resources: [{ resource: folderResource }],
    organizationId: user.organizationId,
  });

  const folderPermissions = userPermissions?.[folderResource];
  if (!folderPermissions) return false;

  // Apps not in any folder get no folder-level edit permission.
  const folderApps = await manager.find(FolderApp, { where: { appId } });
  if (!folderApps.length) return false;

  if (folderPermissions.isAllEditApps) return true;

  const editableFolderIds: string[] = folderPermissions.editAppsInFoldersId || [];
  return folderApps.some((folderApp) => editableFolderIds.includes(folderApp.folderId));
}
