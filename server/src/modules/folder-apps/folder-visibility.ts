import { User } from '@entities/user.entity';
import { USER_ROLE } from '@modules/group-permissions/constants';
import { UserFolderPermissions } from '@modules/ability/types';

export interface FolderVisibilityInput {
  id: string;
  createdBy: string | null;
  /** Whether the folder holds at least one app the user can see on the dashboard. */
  hasVisibleApps: boolean;
}

/**
 * Whether the dashboard shows this app folder to the user. Anything else that reveals a
 * folder's name (the All Apps page menu) asks the same question, so a folder hidden on the
 * dashboard stays hidden there too.
 * - Admin: every folder
 * - End user: only folders holding apps they can see
 * - Builder with folder permissions: folders they are granted, created, or hold apps they can see
 *   ("all" at any tier shows every folder)
 * - No folder permissions (CE / unconfigured EE): every folder
 */
export function isFolderVisibleToUser(
  folder: FolderVisibilityInput,
  user: Pick<User, 'id' | 'roleGroup'>,
  isAdmin: boolean,
  folderPermissions: UserFolderPermissions | undefined
): boolean {
  if (isAdmin) return true;
  if (user.roleGroup === USER_ROLE.END_USER) return folder.hasVisibleApps;
  if (!folderPermissions) return true;
  if (folderPermissions.isAllEditable || folderPermissions.isAllEditApps || folderPermissions.isAllViewable) {
    return true;
  }
  const grantedFolderIds = [
    ...(folderPermissions.editableFoldersId || []),
    ...(folderPermissions.editAppsInFoldersId || []),
    ...(folderPermissions.viewableFoldersId || []),
  ];
  return grantedFolderIds.includes(folder.id) || folder.createdBy === user.id || folder.hasVisibleApps;
}
