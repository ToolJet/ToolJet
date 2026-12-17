/** @group platform */
import { FeatureAbilityFactory } from '@modules/organization-users/ability';
import { FEATURE_KEY } from '@modules/organization-users/constants';
import { OrganizationUser } from '@entities/organization_user.entity';
import { User } from '@entities/user.entity';
import { AbilityService } from '@modules/ability/interfaces/IService';

type Role = 'superAdmin' | 'admin' | 'builder' | 'endUser';

const buildAbility = (role: Role, caller: { tj_auth?: 'pat' | 'api_key'; body?: object } = {}) => {
  const factory = new FeatureAbilityFactory({} as AbilityService);
  const request = {
    ...caller,
    // Pre-computed permissions skip the DB lookup in AbilityFactory.createAbility.
    tj_user_permissions: {
      isSuperAdmin: role === 'superAdmin',
      isAdmin: role === 'superAdmin' || role === 'admin',
      isBuilder: role === 'builder',
      isEndUser: role === 'endUser',
    },
  };
  return factory.createAbility(
    { id: 'u1', organizationId: 'ws' } as User,
    { moduleName: 'organization_user', features: [] },
    [],
    request
  );
};

// Each Workspace Users v2 key with the dashboard key it shares a rule with.
const WORKSPACE_USERS_V2_PAIRS: [FEATURE_KEY, FEATURE_KEY][] = [
  [FEATURE_KEY.CREATE_WORKSPACE_USER_V2, FEATURE_KEY.USER_INVITE],
  [FEATURE_KEY.BULK_CREATE_WORKSPACE_USERS_V2, FEATURE_KEY.USER_BULK_UPLOAD],
  [FEATURE_KEY.UPDATE_WORKSPACE_USER_V2, FEATURE_KEY.USER_UPDATE],
  [FEATURE_KEY.BULK_UPDATE_WORKSPACE_USERS_V2, FEATURE_KEY.USER_UPDATE],
  [FEATURE_KEY.ARCHIVE_WORKSPACE_USER_V2, FEATURE_KEY.USER_ARCHIVE],
  [FEATURE_KEY.UNARCHIVE_WORKSPACE_USER_V2, FEATURE_KEY.USER_UNARCHIVE],
  [FEATURE_KEY.LIST_WORKSPACE_USERS_V2, FEATURE_KEY.VIEW_ALL_USERS],
  [FEATURE_KEY.GET_WORKSPACE_USER_V2, FEATURE_KEY.VIEW_ALL_USERS],
  [FEATURE_KEY.LIST_WORKSPACE_USER_GROUPS_V2, FEATURE_KEY.VIEW_ALL_USERS],
];

const USERS_V2_WRITE_PAIRS: [FEATURE_KEY, FEATURE_KEY | null][] = [
  [FEATURE_KEY.UPDATE_USER_V2, null],
  [FEATURE_KEY.ARCHIVE_USER_V2, FEATURE_KEY.USER_ARCHIVE_ALL],
  [FEATURE_KEY.UNARCHIVE_USER_V2, FEATURE_KEY.USER_UNARCHIVE_ALL],
];

describe('Organization users ability | dashboard and External API v2 rules in one place', () => {
  describe('Workspace Users v2', () => {
    it('should let a super admin and a workspace admin do everything the dashboard lets them do', async () => {
      for (const role of ['superAdmin', 'admin'] as Role[]) {
        const ability = await buildAbility(role);
        for (const [v2Key, dashboardKey] of WORKSPACE_USERS_V2_PAIRS) {
          expect([v2Key, ability.can(v2Key, OrganizationUser)]).toEqual([v2Key, true]);
          expect(ability.can(dashboardKey, OrganizationUser)).toBe(true);
        }
      }
    });

    it('should deny builders and end users every Workspace Users v2 route, reads included', async () => {
      for (const role of ['builder', 'endUser'] as Role[]) {
        const ability = await buildAbility(role);
        for (const [v2Key] of WORKSPACE_USERS_V2_PAIRS) {
          expect([role, v2Key, ability.can(v2Key, OrganizationUser)]).toEqual([role, v2Key, false]);
        }
      }
    });
  });

  describe('Users v2 writes', () => {
    it('should keep PATCH, archive and unarchive of instance users to super admins, as archive-all is on the dashboard', async () => {
      for (const role of ['superAdmin', 'admin', 'builder', 'endUser'] as Role[]) {
        const ability = await buildAbility(role);
        const superAdmin = role === 'superAdmin';
        for (const [v2Key, dashboardKey] of USERS_V2_WRITE_PAIRS) {
          expect([role, v2Key, ability.can(v2Key, OrganizationUser)]).toEqual([role, v2Key, superAdmin]);
          if (dashboardKey) expect(ability.can(dashboardKey, OrganizationUser)).toBe(superAdmin);
        }
      }
    });

    it("should refuse a super admin's PAT that sets a password on PATCH, and allow its other changes", async () => {
      const withPassword = await buildAbility('superAdmin', { tj_auth: 'pat', body: { password: 'new-password' } });
      expect(withPassword.can(FEATURE_KEY.UPDATE_USER_V2, OrganizationUser)).toBe(false);

      const nameOnly = await buildAbility('superAdmin', { tj_auth: 'pat', body: { name: 'New Name' } });
      expect(nameOnly.can(FEATURE_KEY.UPDATE_USER_V2, OrganizationUser)).toBe(true);
    });
  });
});
