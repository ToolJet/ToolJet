/** @group platform */
import { NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { User } from '@entities/user.entity';
import { USER_STATUS, USER_TYPE } from '@modules/users/constants/lifecycle';
import { GroupPermissionsRepository } from '@modules/group-permissions/repository';
import { actingUser } from '@modules/external-apis/helpers/acting-user';

const repositoryReturning = (admin: User | null) =>
  ({ findActiveAdminForOrg: jest.fn().mockResolvedValue(admin) }) as unknown as GroupPermissionsRepository & {
    findActiveAdminForOrg: jest.Mock;
  };

const userIn = (organizationId: string): User =>
  Object.assign(new User(), { id: 'u1', email: 'owner@tooljet.io', organizationId });

describe('External API v2 acting user', () => {
  it('should act as the PAT owner in their own workspace', async () => {
    const owner = userIn('ws-1');
    const repository = repositoryReturning(null);

    await expect(actingUser(owner, 'ws-1', repository)).resolves.toBe(owner);
    expect(repository.findActiveAdminForOrg).not.toHaveBeenCalled();
  });

  it('should act as the PAT owner in another workspace without changing the original user', async () => {
    const owner = userIn('ws-1');

    const acting = await actingUser(owner, 'ws-2', repositoryReturning(null));

    expect(acting).not.toBe(owner);
    expect(acting).toBeInstanceOf(User);
    expect(acting).toMatchObject({ id: 'u1', email: 'owner@tooljet.io', organizationId: 'ws-2' });
    expect(owner.organizationId).toBe('ws-1');
  });

  it("should act as the workspace's longest-standing active admin for the shared secret", async () => {
    const admin = Object.assign(new User(), { id: 'admin-1' });
    const repository = repositoryReturning(admin);
    const manager = {} as EntityManager;

    const acting = await actingUser(undefined, 'ws-2', repository, manager);

    expect(acting).toMatchObject({ id: 'admin-1', organizationId: 'ws-2' });
    expect(repository.findActiveAdminForOrg).toHaveBeenCalledWith('ws-2', {}, manager);
  });

  it('should fall back to the oldest active super admin when the workspace has no admin', async () => {
    const superAdmin = Object.assign(new User(), { id: 'super-1' });
    const manager = { findOne: jest.fn().mockResolvedValue(superAdmin) } as unknown as EntityManager & {
      findOne: jest.Mock;
    };

    const acting = await actingUser(undefined, 'ws-2', repositoryReturning(null), manager);

    expect(acting).toMatchObject({ id: 'super-1', organizationId: 'ws-2' });
    expect(manager.findOne).toHaveBeenCalledWith(User, {
      where: { userType: USER_TYPE.INSTANCE, status: USER_STATUS.ACTIVE },
      order: { createdAt: 'ASC' },
    });
  });

  it('should 404 when the workspace has no admin and the instance no super admin', async () => {
    const manager = { findOne: jest.fn().mockResolvedValue(null) } as unknown as EntityManager;
    await expect(actingUser(undefined, 'ws-2', repositoryReturning(null), manager)).rejects.toThrow(NotFoundException);
  });
});
