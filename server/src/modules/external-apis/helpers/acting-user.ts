import { NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { User } from '@entities/user.entity';
import { USER_STATUS, USER_TYPE } from '@modules/users/constants/lifecycle';
import { GroupPermissionsRepository } from '@modules/group-permissions/repository';

/**
 * The user a v2 write runs as in `workspaceId`: the PAT owner, or for the shared secret (which has no
 * user) the workspace's longest-standing active admin. Dashboard functions take a `user` and read its `id`
 * and `organizationId`, so this is how a v2 call names both the actor and the target workspace.
 * `excludeUserId` keeps the target of a demotion from being picked to receive its own apps.
 */
export async function actingUser(
  requestUser: User | undefined,
  workspaceId: string,
  groupPermissionsRepository: GroupPermissionsRepository,
  manager?: EntityManager,
  options: { excludeUserId?: string } = {}
): Promise<User> {
  if (requestUser) {
    return requestUser.organizationId === workspaceId
      ? requestUser
      : Object.assign(Object.create(Object.getPrototypeOf(requestUser)), requestUser, { organizationId: workspaceId });
  }
  // A workspace created through v2 has no admin yet, so the shared secret acts as a super admin there.
  const admin =
    (await groupPermissionsRepository.findActiveAdminForOrg(workspaceId, options, manager)) ??
    (await (manager ?? groupPermissionsRepository.manager).findOne(User, {
      where: { userType: USER_TYPE.INSTANCE, status: USER_STATUS.ACTIVE },
      order: { createdAt: 'ASC' },
    }));
  if (!admin) throw new NotFoundException('Workspace not found');
  admin.organizationId = workspaceId;
  return admin;
}
