import { DataSource, Repository, Brackets, EntityManager, DeepPartial } from 'typeorm';
import { OrganizationUser } from '@entities/organization_user.entity';
import {
  USER_STATUS,
  USER_TYPE,
  WORKSPACE_STATUS,
  WORKSPACE_USER_SOURCE,
  WORKSPACE_USER_STATUS,
} from '@modules/users/constants/lifecycle';
import { Injectable } from '@nestjs/common';
import { UserFilterOptions, WorkspaceMemberQuery } from './types';
import { GroupUsers } from '@entities/group_users.entity';
import { GROUP_PERMISSIONS_TYPE } from '@modules/group-permissions/constants';
import { MAX_CLOUD_WORKSPACES_PER_USER } from './constants';
import { Organization } from '@entities/organization.entity';
import { User } from '@entities/user.entity';
import { dbTransactionWrap } from '@helpers/database.helper';
import * as uuid from 'uuid';

@Injectable()
export class OrganizationUsersRepository extends Repository<OrganizationUser> {
  constructor(private dataSource: DataSource) {
    super(OrganizationUser, dataSource.createEntityManager());
  }

  async createOne(
    user: User,
    organization: DeepPartial<Organization>,
    isInvite?: boolean,
    manager?: EntityManager,
    source: WORKSPACE_USER_SOURCE = WORKSPACE_USER_SOURCE.INVITE,
    isDefaultOrganization: boolean = false
  ): Promise<OrganizationUser> {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      const newInvitationToken = isInvite ? uuid.v4() : null;
      const linkExpiryMinutes = parseInt(process.env.LINK_EXPIRY_MINUTES || '0', 10);
      const newInvitationTokenExpiry =
        isInvite && !isNaN(linkExpiryMinutes) && linkExpiryMinutes > 0
          ? new Date(Date.now() + linkExpiryMinutes * 60 * 1000)
          : null;

      return await manager.save(
        manager.create(OrganizationUser, {
          userId: user.id,
          organization,
          invitationToken: newInvitationToken,
          invitationTokenExpiry: newInvitationTokenExpiry,
          status: isInvite ? WORKSPACE_USER_STATUS.INVITED : WORKSPACE_USER_STATUS.ACTIVE,
          source: isDefaultOrganization ? WORKSPACE_USER_SOURCE.SIGNUP : source,
          role: 'all-users',
          createdAt: new Date(),
          updatedAt: new Date(),
        })
      );
    }, manager);
  }

  async fetchUsersByValue(organizationId: string, searchInput: string): Promise<any> {
    if (!searchInput) {
      return [];
    }

    const options: UserFilterOptions = {
      searchText: searchInput,
    };

    const query = this.createOrganizationUsersQuery(organizationId, options, 'or', true);

    const rawResults = await query.orderBy('user.email', 'ASC').limit(10).getRawMany();

    const uniqueEmails = new Set();
    const organizationUsers = rawResults.filter((row) => {
      if (!uniqueEmails.has(row.user_email)) {
        uniqueEmails.add(row.user_email);
        return true;
      }
      return false;
    });

    return organizationUsers.map((row) => ({
      email: row.user_email,
      firstName: row.user_first_name,
      lastName: row.user_last_name,
      name: `${row.user_first_name || ''} ${row.user_last_name || ''}`.trim(),
      id: row.organization_user_id,
      userId: row.user_id,
    }));
  }

  private createOrganizationUsersQuery(
    organizationId: string,
    options: UserFilterOptions,
    condition: 'and' | 'or' = 'or',
    getSuperAdmin: boolean = false
  ) {
    const query = this.createQueryBuilder('organization_user')
      .innerJoinAndSelect('organization_user.user', 'user')
      .innerJoinAndSelect(
        'user.userPermissions',
        'userPermissions',
        'userPermissions.organizationId = :organizationId',
        { organizationId }
      )
      .where('organization_user.organizationId = :organizationId', { organizationId });

    if (getSuperAdmin) {
      query.orWhere('user.userType = :userType', { userType: USER_TYPE.INSTANCE });
    }

    if (options.searchText) {
      query.andWhere(
        new Brackets((qb) => {
          const searchLower = options.searchText.trim().toLowerCase();
          const parts = searchLower.split(/\s+/); // Handle multiple spaces

          qb.where('LOWER(user.email) LIKE :email', { email: `%${searchLower}%` })
            .orWhere('LOWER(user.firstName) LIKE :firstName', { firstName: `%${searchLower}%` })
            .orWhere('LOWER(user.lastName) LIKE :lastName', { lastName: `%${searchLower}%` });

          if (parts.length > 1) {
            const firstWord = parts[0];
            const lastWord = parts.slice(1).join(' ');

            qb.orWhere('(LOWER(user.firstName) LIKE :splitFirstName AND LOWER(user.lastName) LIKE :splitLastName)', {
              splitFirstName: `%${firstWord}%`,
              splitLastName: `%${lastWord}%`,
            });
          }
        })
      );
    }

    if (options.status) {
      const statusCondition = condition === 'and' ? 'andWhere' : 'orWhere';
      query[statusCondition]('organization_user.status = :status', { status: options.status });
    }

    return query;
  }

  findByInvitationToken(invitationToken: string): Promise<OrganizationUser | null> {
    return this.findOne({
      where: {
        invitationToken,
      },
      relations: ['organization', 'user'],
    });
  }

  async fetchOrganizationUsersCount(organizationId: string, options: UserFilterOptions, manager?: EntityManager) {
    const condition = options?.searchText ? 'and' : 'or';
    const query = this.createOrganizationUsersQuery(organizationId, options, condition);
    return await query.getCount();
  }

  async fetchUsersWithDetails(
    organizationId: string,
    options: UserFilterOptions,
    page: number,
    pageSize: number
  ): Promise<[OrganizationUser[], number]> {
    const condition = options?.searchText || options?.status ? 'and' : 'or';
    return this.createOrganizationUsersQuery(organizationId, options, condition)
      .leftJoinAndSelect('user.userDetails', 'userDetails')
      .orderBy('user.firstName', 'ASC')
      .take(pageSize)
      .skip(pageSize * (page - 1))
      .getManyAndCount();
  }

  async queryUserWorkspaces(
    userId: string,
    { page, perPage }: { page: number; perPage: number },
    manager?: EntityManager
  ): Promise<{ organizationUsers: OrganizationUser[]; totalCount: number }> {
    const [organizationUsers, totalCount] = await (manager ?? this.manager)
      .createQueryBuilder(OrganizationUser, 'organizationUser')
      .innerJoinAndSelect('organizationUser.organization', 'organization')
      .where('organizationUser.userId = :userId', { userId })
      .orderBy('organization.createdAt', 'DESC')
      .addOrderBy('organization.id', 'ASC')
      .skip((page - 1) * perPage)
      .take(perPage)
      .getManyAndCount();
    return { organizationUsers, totalCount };
  }

  async findWorkspaceMember(
    userId: string,
    organizationId: string,
    manager?: EntityManager
  ): Promise<OrganizationUser | null> {
    return (manager ?? this.manager).findOne(OrganizationUser, { where: { userId, organizationId } });
  }

  async queryWorkspaceMembers(
    { organizationId, search, status, role, page, perPage }: WorkspaceMemberQuery,
    manager?: EntityManager
  ): Promise<{ organizationUsers: OrganizationUser[]; totalCount: number }> {
    const qb = (manager ?? this.manager)
      .createQueryBuilder(OrganizationUser, 'organizationUser')
      .innerJoinAndSelect('organizationUser.user', 'user')
      .where('organizationUser.organizationId = :organizationId', { organizationId });
    if (search) {
      qb.andWhere('(user.firstName ILIKE :search OR user.lastName ILIKE :search OR user.email ILIKE :search)', {
        search: `%${search}%`,
      });
    }
    if (status) {
      qb.andWhere('organizationUser.status = :status', { status });
    }
    if (role) {
      qb.innerJoin(GroupUsers, 'roleGroupUser', 'roleGroupUser.userId = organizationUser.userId').innerJoin(
        'roleGroupUser.group',
        'roleGroup',
        'roleGroup.organizationId = :organizationId AND roleGroup.type = :defaultGroupType AND roleGroup.name = :role',
        { defaultGroupType: GROUP_PERMISSIONS_TYPE.DEFAULT, role }
      );
    }
    const [organizationUsers, totalCount] = await qb
      .orderBy('organizationUser.createdAt', 'DESC')
      .addOrderBy('organizationUser.id', 'ASC')
      .skip((page - 1) * perPage)
      .take(perPage)
      .getManyAndCount();
    return { organizationUsers, totalCount };
  }

  async getActiveWorkspacesCount(userId: string): Promise<number> {
    return await this.count({
      where: {
        userId,
        status: WORKSPACE_USER_STATUS.ACTIVE,
      },
    });
  }

  async countActiveOrganizationsForUser(userId: string, manager?: EntityManager): Promise<number> {
    return dbTransactionWrap(async (manager: EntityManager) => {
      return manager.count(OrganizationUser, {
        where: {
          userId,
          status: WORKSPACE_USER_STATUS.ACTIVE,
          organization: {
            status: WORKSPACE_STATUS.ACTIVE,
          },
        },
        relations: ['organization'],
      });
    }, manager || this.manager);
  }

  // Cloud: the user's workspace limit, or the default when the team hasn't set one.
  async getCloudWorkspaceLimit(userId: string, manager?: EntityManager): Promise<number> {
    return dbTransactionWrap(async (manager: EntityManager) => {
      const user = await manager.findOne(User, { where: { id: userId }, select: ['id', 'workspaceLimit'] });
      return user?.workspaceLimit ?? MAX_CLOUD_WORKSPACES_PER_USER;
    }, manager || this.manager);
  }

  async getOrganizationUser(organizationId: string, manager?: EntityManager) {
    return dbTransactionWrap(async (manager: EntityManager) => {
      return await manager.findOne(OrganizationUser, { where: { organizationId } });
    }, manager || this.manager);
  }

  async getOrganizationUserByUserId(userId: string, manager?: EntityManager) {
    return dbTransactionWrap(async (manager: EntityManager) => {
      return await manager.find(OrganizationUser, { where: { userId, status: USER_STATUS.ACTIVE } });
    }, manager || this.manager);
  }
}
