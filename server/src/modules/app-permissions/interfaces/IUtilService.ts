import { User } from '@entities/user.entity';
import { GroupPermissions } from '@entities/group_permissions.entity';
import { CreatePermissionDto, FetchAppPermissionUsersOptions } from '../dto';

export interface IUtilService {
  getUsersWithViewAccess(
    appId: string,
    organizationId: string,
    options?: FetchAppPermissionUsersOptions
  ): Promise<User[]>;

  getUserGroupsWithViewAccess(appId: string, organizationId: string): Promise<GroupPermissions[]>;

  createPagePermission(pageId: string, body: CreatePermissionDto): Promise<any>;

  updatePagePermission(pageId: string, body: CreatePermissionDto): Promise<any>;

  createQueryPermission(queryId: string, body: CreatePermissionDto): Promise<any>;

  updateQueryPermission(queryId: string, body: CreatePermissionDto): Promise<any>;

  createComponentPermission(componentId: string, body: CreatePermissionDto): Promise<any>;

  updateComponentPermission(componentId: string, body: CreatePermissionDto): Promise<any>;
}
