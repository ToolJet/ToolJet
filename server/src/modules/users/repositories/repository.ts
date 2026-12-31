import { updateSecurityEntity } from '@modules/mcp-oauth/revocation';
import { Injectable } from '@nestjs/common';
import {
  DataSource,
  EntityManager,
  FindOptionsOrder,
  FindOptionsSelect,
  FindOptionsWhere,
  ILike,
  In,
  Repository,
} from 'typeorm';
import { User } from '@entities/user.entity';
import { dbTransactionWrap } from '@helpers/database.helper';
import { WORKSPACE_STATUS, WORKSPACE_USER_STATUS } from '@modules/users/constants/lifecycle';
import { UserDetails } from '@entities/user_details.entity';
import * as bcrypt from 'bcrypt';
import { Organization } from '@entities/organization.entity';
import { OrganizationUser } from '@entities/organization_user.entity';
import { isSuperAdmin } from '@helpers/utils.helper';
import * as uuid from 'uuid';
import { USER_ROLE } from '@modules/group-permissions/constants';
import { USER_STATUS } from '@modules/users/constants/lifecycle';

type UserFilterOptions = { searchText?: string; status?: string; page?: number };

@Injectable()
export class UserRepository extends Repository<User> {
  constructor(private dataSource: DataSource) {
    super(User, dataSource.createEntityManager());
  }

  async getPaginatedData(options: UserFilterOptions): Promise<{ items: Array<User>; total: number }> {
    const findOptions: FindOptionsWhere<User> = {
      organizationUsers: {
        organization: {
          status: WORKSPACE_STATUS.ACTIVE,
        },
      },
    };

    if (options?.status) {
      findOptions.status = options?.status;
    }

    // For the search query, create an array of conditions
    let whereOptions: FindOptionsWhere<User> | FindOptionsWhere<User>[] = findOptions;

    if (options?.searchText) {
      const searchLower = options.searchText.trim().toLowerCase();

      // Create an array of OR conditions
      whereOptions = [
        { ...findOptions, email: ILike(`%${searchLower}%`) },
        { ...findOptions, firstName: ILike(`%${searchLower}%`) },
        { ...findOptions, lastName: ILike(`%${searchLower}%`) },
      ];

      const parts = searchLower.split(/\s+/);

      if (parts.length > 1) {
        const firstWord = parts[0];
        const lastWord = parts.slice(1).join(' ');

        whereOptions.push({
          ...findOptions,
          firstName: ILike(`%${firstWord}%`),
          lastName: ILike(`%${lastWord}%`),
        });
      }
    }

    const [items, total] = await this.manager.findAndCount(User, {
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        avatarId: true,
        status: true,
        userType: true,
        createdAt: true,
        mfaEnabled: true,
        organizationUsers: {
          id: true,
          status: true,
          organizationId: true,
          organization: {
            name: true,
            status: true,
          },
        },
      },
      relations: {
        organizationUsers: {
          organization: true,
        },
      },
      where: whereOptions,
      order: { createdAt: 'ASC' },
      take: 10,
      skip: 10 * (options?.page ? options?.page - 1 : 0),
    });

    return {
      items,
      total,
    };
  }

  async createOrUpdate(user: Partial<User>, manager?: EntityManager): Promise<User> {
    //not using upsert because hook is not supported for password digest
    return dbTransactionWrap(async (manager: EntityManager) => {
      const existingUser = await manager.findOne(User, { where: { email: user.email } });

      if (existingUser) {
        await updateSecurityEntity(manager, User, { id: existingUser.id }, user);
        return manager.findOne(User, { where: { id: existingUser.id } });
      } else {
        const newUser = manager.create(User, user);
        return manager.save(User, newUser);
      }
    }, manager || this.manager);
  }

  getUserDetails(userId: string, organizationId: string, manager?: EntityManager): Promise<UserDetails> {
    return dbTransactionWrap((manager: EntityManager) => {
      return manager.findOne(UserDetails, {
        where: {
          userId: userId,
          organizationId: organizationId,
        },
      });
    }, manager || this.manager);
  }

  getUser(
    options: FindOptionsWhere<User>,
    order?: FindOptionsOrder<User>,
    relations?: string[],
    select?: FindOptionsSelect<User>,
    manager?: EntityManager
  ): Promise<User> {
    return dbTransactionWrap((manager: EntityManager) => {
      return manager.findOne(User, {
        where: { ...options },
        order: order ? order : undefined,
        select: select ? select : undefined,
        relations: relations ? relations : undefined,
      });
    }, manager || this.manager);
  }

  getUsers(
    options: FindOptionsWhere<User>,
    order?: FindOptionsOrder<User>,
    relations?: string[],
    select?: FindOptionsSelect<User>,
    manager?: EntityManager
  ): Promise<User[]> {
    return dbTransactionWrap((manager: EntityManager) => {
      return manager.find(User, {
        where: { ...options },
        order: order ? order : undefined,
        select: select ? select : undefined,
        relations: relations ? relations : undefined,
      });
    }, manager || this.manager);
  }

  async updateOne(userId: string, updatableParams: Partial<User>, manager?: EntityManager): Promise<void> {
    await this.updateIf({ id: userId }, updatableParams, manager);
  }

  // Compare and consume a reset token in the same UPDATE that writes the password.
  async updateIf(
    where: FindOptionsWhere<User> & { id: string },
    patch: Partial<User>,
    manager?: EntityManager
  ): Promise<boolean> {
    const changes = patch.password
      ? {
          ...patch,
          password: await bcrypt.hash(patch.password, 10),
          forgotPasswordToken: null,
          forgotPasswordTokenExpiry: null,
          expiredPasswordToken: null,
          expiredPasswordTokenExpiry: null,
          passwordRetryCount: 0,
          passwordLockedUntil: null,
        }
      : patch;
    return dbTransactionWrap(async (transaction: EntityManager) => {
      const result = await updateSecurityEntity(transaction, User, where, changes);
      return result.affected === 1;
    }, manager || this.manager);
  }

  async recordFailedPassword(user: User, limit: number, lockMinutes: number): Promise<void> {
    // A stale request cannot extend a lock, or count against a recently changed password.
    const count = 'CASE WHEN password_locked_until <= NOW() THEN 1 ELSE LEAST(password_retry_count + 1, :limit) END';
    await this.createQueryBuilder()
      .update(User)
      .set({
        passwordRetryCount: () => count,
        passwordLockedUntil: () =>
          `CASE WHEN (${count}) >= :limit THEN NOW() + :minutes * INTERVAL '1 minute' ELSE NULL END`,
      })
      .where({ id: user.id, password: user.password })
      .andWhere('(password_locked_until IS NULL OR password_locked_until <= NOW())')
      .setParameters({ limit, minutes: lockMinutes })
      .execute();
  }

  async upsertUserDetails(
    updatableParams: Partial<UserDetails>,
    conflictsPaths: string[],
    manager?: EntityManager
  ): Promise<void> {
    await manager.upsert(UserDetails, updatableParams, conflictsPaths);
  }

  async getUserWithAdminRole(organizationId: string, manager?: EntityManager): Promise<User | null> {
    return await dbTransactionWrap((manager: EntityManager) => {
      return manager
        .createQueryBuilder(User, 'user')
        .innerJoin('user.userGroups', 'groupUsers')
        .innerJoin('groupUsers.group', 'group')
        .where('group.name = :groupName', { groupName: USER_ROLE.ADMIN })
        .andWhere('group.organizationId = :organizationId', { organizationId })
        .getOne();
    }, manager || this.manager);
  }

  async getUsersWithActiveOrganizations(
    statusList: string[],
    roles: USER_ROLE[],
    manager?: EntityManager
  ): Promise<User[]> {
    const repo = (manager || this.manager).getRepository(User);

    const users = await repo
      .createQueryBuilder('user')
      .select('user.id')
      .innerJoinAndSelect('user.organizationUsers', 'organizationUsers')
      .innerJoinAndSelect('organizationUsers.organization', 'organization')
      .innerJoinAndSelect('user.userPermissions', 'userPermissions')
      .where('user.status != :archivedUser', { archivedUser: USER_STATUS.ARCHIVED })
      .andWhere('organizationUsers.status IN (:...statusList)', { statusList })
      // Exclude archived organizations
      .andWhere('organization.status != :archivedOrg', { archivedOrg: WORKSPACE_STATUS.ARCHIVE })
      .andWhere('userPermissions.name IN (:...roles)', { roles })
      // CRITICAL: Ensure the permission belongs to the same active organization
      .andWhere('userPermissions.organizationId = organizationUsers.organizationId')
      .getMany();

    return users;
  }

  async findByEmail(
    email: string,
    organizationId?: string,
    status?: string | Array<string>,
    manager?: EntityManager
  ): Promise<User> {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      let user: User;

      if (!organizationId) {
        user = await manager.findOne(User, {
          where: { email },
        });
      } else {
        const statusList = status
          ? typeof status === 'object'
            ? status
            : [status]
          : [WORKSPACE_USER_STATUS.ACTIVE, WORKSPACE_USER_STATUS.INVITED, WORKSPACE_USER_STATUS.ARCHIVED];

        user = await manager.findOne(User, {
          where: {
            email: email,
            organizationUsers: {
              organizationId: organizationId,
              status: In(statusList),
              organization: { status: In([WORKSPACE_STATUS.ACTIVE, WORKSPACE_STATUS.ARCHIVE]) },
            },
          },
          relations: ['organizationUsers', 'organizationUsers.organization'],
        });

        if (!user) {
          user = await manager.findOne(User, {
            where: { email },
          });

          if (isSuperAdmin(user)) {
            await this.setupSuperAdmin(user, organizationId);
          } else {
            return;
          }
        }
      }
      return user;
    }, manager);
  }

  async setupSuperAdmin(user: User, organizationId?: string): Promise<void> {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      // Use Organization repository
      const organizations: Organization[] = await manager.find(
        Organization,
        organizationId ? { where: { id: organizationId } } : {}
      );
      user.organizationUsers = organizations?.map((organization): OrganizationUser => {
        return {
          id: uuid.v4(),
          userId: user.id,
          organizationId: organization.id,
          organization: organization,
          status: 'active',
          source: 'invite',
          role: null,
          invitationToken: null,
          invitationTokenExpiry: null,
          llmProvider: null,
          llmModel: null,
          llmModelContextWindow: null,
          createdAt: null,
          updatedAt: null,
          user,
          hasId: null,
          save: null,
          remove: null,
          softRemove: null,
          recover: null,
          reload: null,
        };
      });
    });
  }
}
