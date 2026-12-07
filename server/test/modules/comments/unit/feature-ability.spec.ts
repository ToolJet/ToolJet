/** @group platform */
import { FeatureAbilityFactory, CommentsAbility } from '@modules/comments/ability';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { ALL_FEATURES, READ_FEATURES } from '@modules/comments/constants';
import { FEATURES } from '@modules/comments/constants/features';
import { AppCommentThread } from '@entities/app_comment_thread.entity';
import { MODULES } from '@modules/app/constants/modules';
import { DEFAULT_USER_PERMISSIONS } from '@modules/ability/constants';
import { UserAllPermissions } from '@modules/app/types';
import { buildAbilityViaFactory, expectFeatures } from 'test-helper';

const APP_ID = 'app-1';
const OTHER_APP_ID = 'app-2';
const WRITE_FEATURES = ALL_FEATURES.filter((feature) => !READ_FEATURES.includes(feature));

describe('FeatureAbilityFactory :: comments', () => {
  const factory = new FeatureAbilityFactory({} as AbilityService);

  const build = (overrides: Partial<UserAllPermissions>) =>
    buildAbilityViaFactory<CommentsAbility>(
      factory,
      { user: { id: 'user-1', organizationId: 'org-1' } as UserAllPermissions['user'], ...overrides },
      undefined,
      { tj_resource_id: APP_ID }
    );

  const withAppPermissions = (appPermissions: Partial<(typeof DEFAULT_USER_PERMISSIONS)[MODULES.APP]>) => ({
    userPermission: {
      ...DEFAULT_USER_PERMISSIONS,
      [MODULES.APP]: { ...DEFAULT_USER_PERMISSIONS[MODULES.APP], ...appPermissions },
    },
  });

  describe('with edit access to the app', () => {
    it.each([
      ['an admin', { isAdmin: true }],
      ['a super admin', { superAdmin: true }],
      ['a builder who can edit every app', withAppPermissions({ isAllEditable: true })],
      ['a builder who can edit this app', withAppPermissions({ editableAppsId: [APP_ID] })],
    ])('should allow every comment feature for %s', async (_who, permissions) => {
      const ability = await build(permissions);
      expectFeatures(ability, AppCommentThread, { allowed: ALL_FEATURES });
    });
  });

  describe('with view access only', () => {
    it.each([
      ['a user who can view every app', withAppPermissions({ isAllViewable: true })],
      ['a user who can view this app', withAppPermissions({ viewableAppsId: [APP_ID] })],
    ])('should allow reading threads but nothing else for %s', async (_who, permissions) => {
      const ability = await build(permissions);
      expectFeatures(ability, AppCommentThread, { allowed: READ_FEATURES, denied: WRITE_FEATURES });
    });
  });

  describe('without access to the app', () => {
    it.each([
      ['a builder who can edit another app only', withAppPermissions({ editableAppsId: [OTHER_APP_ID] })],
      ['a user who can view another app only', withAppPermissions({ viewableAppsId: [OTHER_APP_ID] })],
      ['a user with no app permissions', {}],
    ])('should deny every comment feature for %s', async (_who, permissions) => {
      const ability = await build(permissions);
      expectFeatures(ability, AppCommentThread, { denied: ALL_FEATURES });
    });
  });
});

describe('comment feature config', () => {
  it('should require a licence and never skip checks on public apps for every feature', () => {
    const configs = Object.values(FEATURES[MODULES.APP_COMMENTS]);
    expect(configs).toHaveLength(ALL_FEATURES.length);
    configs.forEach((config) => expect(config).toMatchObject({ license: 'valid', shouldNotSkipPublicApp: true }));
  });
});
