import { User } from '@entities/user.entity';
import { IUtilService } from './interfaces/IUtilService';
import { Injectable } from '@nestjs/common';
import { GroupPermissions } from '@entities/group_permissions.entity';
import { CreatePermissionDto, FetchAppPermissionUsersOptions } from './dto';

@Injectable()
export class AppPermissionsUtilService implements IUtilService {
  constructor() {}

  async getUserGroupsWithViewAccess(appId: string, organizationId: string): Promise<GroupPermissions[]> {
    throw new Error('Method not implemented.');
  }

  async getUsersWithViewAccess(
    appId: string,
    organizationId: string,
    options?: FetchAppPermissionUsersOptions
  ): Promise<User[]> {
    throw new Error('Method not implemented.');
  }

  async createPagePermission(pageId: string, body: CreatePermissionDto): Promise<any> {
    throw new Error('Method not implemented.');
  }

  async updatePagePermission(pageId: string, body: CreatePermissionDto): Promise<any> {
    throw new Error('Method not implemented.');
  }

  async createQueryPermission(queryId: string, body: CreatePermissionDto): Promise<any> {
    throw new Error('Method not implemented.');
  }

  async updateQueryPermission(queryId: string, body: CreatePermissionDto): Promise<any> {
    throw new Error('Method not implemented.');
  }

  async createComponentPermission(componentId: string, body: CreatePermissionDto): Promise<any> {
    throw new Error('Method not implemented.');
  }

  async updateComponentPermission(componentId: string, body: CreatePermissionDto): Promise<any> {
    throw new Error('Method not implemented.');
  }
}
