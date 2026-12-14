import { NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { User } from '@entities/user.entity';
import { GroupPermissionsRepository } from '@modules/group-permissions/repository';

/**
 * The user a v2 write runs as in `workspaceId`: the PAT owner, or for the shared secret (which has no
 * user) the workspace's admin. Dashboard functions take a `user` and read its `id` and
 * `organizationId`, so this is how a v2 call names both the actor and the target workspace.
 */
export async function actingUser(
  requestUser: User | undefined,
  workspaceId: string,
  groupPermissionsRepository: GroupPermissionsRepository,
  manager?: EntityManager
): Promise<User> {
  if (requestUser) {
    return requestUser.organizationId === workspaceId
      ? requestUser
      : Object.assign(Object.create(Object.getPrototypeOf(requestUser)), requestUser, { organizationId: workspaceId });
  }
  const admin = await groupPermissionsRepository.getAdminUserForOrg(workspaceId, manager);
  if (!admin) throw new NotFoundException('Workspace not found');
  admin.organizationId = workspaceId;
  return admin;
}
