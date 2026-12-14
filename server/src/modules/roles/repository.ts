import { GroupPermissions } from '@entities/group_permissions.entity';
import { User } from '@entities/user.entity';
import { dbTransactionWrap } from '@helpers/database.helper';
import { USER_STATUS } from '@modules/users/constants/lifecycle';
import { USER_ROLE, GROUP_PERMISSIONS_TYPE, USER_ROLE_PRECEDENCE } from '@modules/group-permissions/constants';
import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager, In, Not, Repository } from 'typeorm';

export const highestRole = (roles: GroupPermissions[]): GroupPermissions | null =>
  [...roles].sort(
    (a, b) => USER_ROLE_PRECEDENCE.indexOf(a.name as USER_ROLE) - USER_ROLE_PRECEDENCE.indexOf(b.name as USER_ROLE)
  )[0] ?? null;

@Injectable()
export class RolesRepository extends Repository<GroupPermissions> {
  constructor(private dataSource: DataSource) {
    super(GroupPermissions, dataSource.createEntityManager());
  }

  async getRole(role: USER_ROLE, organizationId: string, manager?: EntityManager): Promise<GroupPermissions> {
    return dbTransactionWrap((manager) => {
      return manager.findOne(GroupPermissions, {
        where: {
          name: role,
          organizationId,
          type: GROUP_PERMISSIONS_TYPE.DEFAULT,
        },
      });
    }, manager || this.manager);
  }

  async getRoleUsersList(
    role: USER_ROLE,
    organizationId: string,
    userIds?: string[],
    manager?: EntityManager
  ): Promise<User[]> {
    return dbTransactionWrap(async (manager: EntityManager) => {
      return manager.find(User, {
        relations: {
          userGroups: {
            group: true,
          },
          organizationUsers: true,
        },
        where: {
          id: userIds ? In(userIds) : undefined,
          userGroups: {
            group: {
              organizationId: organizationId,
              type: GROUP_PERMISSIONS_TYPE.DEFAULT,
              name: role,
            },
          },
          organizationUsers: {
            organizationId: organizationId,
            status: Not(USER_STATUS.ARCHIVED),
          },
        },
      });
    }, manager || this.manager);
  }

  async getUserRole(userId: string, organizationId: string, manager?: EntityManager): Promise<GroupPermissions | null> {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      return highestRole(
        await manager.find(GroupPermissions, {
          where: {
            type: GROUP_PERMISSIONS_TYPE.DEFAULT,
            organizationId: organizationId,
            groupUsers: {
              userId: userId,
            },
          },
          relations: {
            groupUsers: true,
          },
        })
      );
    }, manager || this.manager);
  }

  async getUserRoles(userIds: string[], organizationId: string, manager?: EntityManager): Promise<Map<string, string>> {
    if (!userIds.length) return new Map();
    const groups = await (manager ?? this.manager).find(GroupPermissions, {
      where: { type: GROUP_PERMISSIONS_TYPE.DEFAULT, organizationId, groupUsers: { userId: In(userIds) } },
      relations: { groupUsers: true },
    });
    const wanted = new Set(userIds);
    const rolesByUser = new Map<string, GroupPermissions[]>();
    for (const group of groups) {
      for (const { userId } of group.groupUsers) {
        if (wanted.has(userId)) rolesByUser.set(userId, [...(rolesByUser.get(userId) ?? []), group]);
      }
    }
    return new Map([...rolesByUser].map(([userId, roles]) => [userId, highestRole(roles)?.name]));
  }

  getAdminRoleOfOrganization(organizationId: string, manager?: EntityManager): Promise<GroupPermissions> {
    return dbTransactionWrap(async (manager: EntityManager) => {
      return manager.findOne(GroupPermissions, {
        where: { organizationId, type: GROUP_PERMISSIONS_TYPE.DEFAULT, name: USER_ROLE.ADMIN },
      });
    }, manager || this.manager);
  }
}
