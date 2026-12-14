import { User } from 'src/entities/user.entity';
import { Response } from 'express';
import { EntityManager } from 'typeorm';
import { InviteNewUserDto } from '@modules/organization-users/dto/invite-new-user.dto';
import { UpdateOrgUserDto } from '../dto';
import { DirectActivation } from '../types';
import { OrganizationUser } from '@entities/organization_user.entity';

export interface IOrganizationUsersService {
  updateOrgUser(
    organizationUserId: string,
    user: User,
    updateOrgUserDto: UpdateOrgUserDto,
    manager?: EntityManager
  ): Promise<void>;
  archive(id: string, organizationId: string, user?: User, manager?: EntityManager): Promise<void>;
  archiveFromAll(userId: string, user?: User, manager?: EntityManager): Promise<void>;
  unarchiveUser(userId: string, user?: User, manager?: EntityManager): Promise<void>;
  unarchive(
    user: User | undefined,
    id: string,
    organizationId: string,
    options?: { manager?: EntityManager; activate?: boolean }
  ): Promise<void>;
  inviteNewUser(
    currentUser: User,
    inviteNewUserDto: InviteNewUserDto,
    manager?: EntityManager,
    activation?: DirectActivation
  ): Promise<OrganizationUser>;
  bulkUploadUsers(currentUser: User, fileStream: any, res: Response): Promise<void>;
  fetchUsersByValue(organizationId: string, searchInput: string): Promise<any>;
  getUsers(
    user: User,
    query: any
  ): Promise<{
    meta: {
      total_pages: number;
      total_count: number;
      current_page: number;
    };
    users: any[];
  }>;
}
