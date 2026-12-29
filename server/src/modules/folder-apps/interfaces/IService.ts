import { FolderApp } from '@entities/folder_app.entity';
import type { UserPermissions } from '@modules/ability/types';
export interface IFolderAppsService {
  create(folderId: string, appId: string, branchId?: string, organizationId?: string): Promise<FolderApp>;
  bulkCreate(folderId: string, appIds: string[], branchId?: string, organizationId?: string): Promise<FolderApp[]>;
  remove(folderId: string, appId: string, branchId?: string, organizationId?: string): Promise<void>;
  getFolders(
    user: { organizationId: string },
    query: { type: string; searchKey?: string; branchId?: string },
    resolvedPermissions?: UserPermissions
  ): Promise<any>;
}
