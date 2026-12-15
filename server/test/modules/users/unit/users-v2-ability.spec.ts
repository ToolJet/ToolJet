/** @group platform */
import { FeatureAbilityFactory } from '@modules/users/ability';
import { FEATURE_KEY } from '@modules/users/constants';
import { User } from '@entities/user.entity';
import { AbilityService } from '@modules/ability/interfaces/IService';

type Role = 'superAdmin' | 'admin' | 'builder' | 'endUser';

const buildAbility = (role: Role) => {
  const factory = new FeatureAbilityFactory({} as AbilityService);
  const request = {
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
    { moduleName: 'users', features: [] },
    [],
    request
  );
};

const USERS_V2_READS = [FEATURE_KEY.LIST_USERS_V2, FEATURE_KEY.GET_USER_V2, FEATURE_KEY.LIST_USER_WORKSPACES_V2];

describe('Users ability | Users v2 reads', () => {
  it('should let a super admin list and read users, as on the dashboard', async () => {
    const ability = await buildAbility('superAdmin');
    for (const key of [FEATURE_KEY.GET_ALL_USERS, ...USERS_V2_READS]) {
      expect(ability.can(key, User)).toBe(true);
    }
  });

  it('should keep Users v2 reads away from workspace admins, builders and end users', async () => {
    for (const role of ['admin', 'builder', 'endUser'] as Role[]) {
      const ability = await buildAbility(role);
      for (const key of USERS_V2_READS) {
        expect(ability.can(key, User)).toBe(false);
      }
    }
  });
});
