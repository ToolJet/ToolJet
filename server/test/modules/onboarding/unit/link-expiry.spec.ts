import { GoneException } from '@nestjs/common';
import { OnboardingService } from '@modules/onboarding/service';
import { OrganizationUsersUtilService } from '@modules/organization-users/util.service';
import { OrganizationUsersRepository } from '@modules/organization-users/repository';

const original = process.env.LINK_EXPIRY_MINUTES;
const manager = { count: jest.fn(), save: jest.fn((row) => row), create: jest.fn((_, row) => row), findOne: jest.fn() };
jest.mock('@helpers/database.helper', () => ({ dbTransactionWrap: jest.fn((fn) => fn(manager)) }));

describe('Invitation deadlines', () => {
  beforeEach(() => {
    delete process.env.LINK_EXPIRY_MINUTES;
  });
  afterEach(() => {
    if (original === undefined) delete process.env.LINK_EXPIRY_MINUTES;
    else process.env.LINK_EXPIRY_MINUTES = original;
    jest.clearAllMocks();
  });
  it('gives new CE accounts and their workspace invites a deadline', async () => {
    const util: OrganizationUsersUtilService = Object.assign(Object.create(OrganizationUsersUtilService.prototype), {
      userRepository: { createOrUpdate: jest.fn((row) => row) },
    });
    const repository: OrganizationUsersRepository = Object.create(OrganizationUsersRepository.prototype);
    const before = Date.now();
    const user = await util.createOrUpdateUser({}, null, 'workspace', null);
    const invite = await repository.createOne(user, {}, true, manager as unknown as import('typeorm').EntityManager);
    for (const record of [user, invite]) {
      expect(record.invitationToken).toBeTruthy();
      expect(record.invitationTokenExpiry?.getTime()).toBeGreaterThanOrEqual(before + 86400000);
      expect(record.invitationTokenExpiry.getTime()).toBeLessThanOrEqual(Date.now() + 86400000);
    }
  });
  it.each([null, new Date(0)])(
    'rejects an account link without a current expiry (%s) on preview and at setup',
    async (invitationTokenExpiry) => {
      const user = { invitationTokenExpiry, organizationUsers: [] };
      const service: OnboardingService = Object.assign(Object.create(OnboardingService.prototype), {
        userRepository: { findOne: jest.fn().mockResolvedValue(user), updateOne: jest.fn() },
      });
      manager.findOne.mockResolvedValue(user);
      await expect(service.verifyInviteToken('token')).rejects.toThrow(GoneException);
      await expect(
        service.setupAccountFromInvitationToken(undefined, { token: 'token' } as Parameters<
          OnboardingService['setupAccountFromInvitationToken']
        >[1])
      ).rejects.toThrow(GoneException);
    }
  );
  it('rejects a workspace invite that expired after the page loaded', async () => {
    const service: OnboardingService = Object.assign(Object.create(OnboardingService.prototype), {
      userRepository: { findByEmail: jest.fn().mockResolvedValue({ email: 'member@example.com' }) },
      organizationUsersUtilService: {
        findByWorkspaceInviteToken: jest.fn().mockResolvedValue({ orgUserInvitationTokenExpiry: null }),
      },
    });
    await expect(
      service.activateAccountWithToken(
        { email: 'member@example.com', organizationToken: 'id', password: 'StrongPassword123!' },
        undefined
      )
    ).rejects.toThrow(GoneException);
  });
});
