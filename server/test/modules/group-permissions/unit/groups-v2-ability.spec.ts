/** @group platform */
import { FeatureAbility, FeatureAbilityFactory } from '@modules/group-permissions/ability';
import { FEATURE_KEY, GROUP_PERMISSIONS_TYPE, GROUPS_V2_FEATURE_KEYS } from '@modules/group-permissions/constants';
import { GroupPermissions } from '@entities/group_permissions.entity';
import { buildAbilityViaFactory, expectFeatures } from 'test-helper';

const factory = new FeatureAbilityFactory(null as never);
const build = (permissions: Record<string, unknown>, request: Record<string, unknown> = {}) =>
  buildAbilityViaFactory<FeatureAbility>(factory, permissions, undefined, request);

const group = (type = GROUP_PERMISSIONS_TYPE.CUSTOM_GROUP) => Object.assign(new GroupPermissions(), { id: 'g1', type });
const MEMBER_KEYS = [
  FEATURE_KEY.GET_GROUP_V2,
  FEATURE_KEY.ADD_GROUP_USER_V2,
  FEATURE_KEY.BULK_ADD_GROUP_USERS_V2,
  FEATURE_KEY.LIST_GROUP_USERS_V2,
  FEATURE_KEY.REMOVE_GROUP_USER_V2,
];
const GROUP_WRITES = [FEATURE_KEY.CREATE_GROUP_V2, FEATURE_KEY.UPDATE_GROUP_V2, FEATURE_KEY.DELETE_GROUP_V2];

describe('Workspace Groups v2 ability | the dashboard group rules, applied to the v2 keys', () => {
  it('should let a workspace admin and a super admin use every route', async () => {
    for (const role of [{ isAdmin: true }, { superAdmin: true }]) {
      expectFeatures(await build(role), GroupPermissions, { allowed: GROUPS_V2_FEATURE_KEYS });
    }
  });

  it('should refuse a builder or End User who administers no group', async () => {
    for (const role of [{ isBuilder: true }, { isEndUser: true }]) {
      expectFeatures(await build(role, { tj_admin_groups: [] }), GroupPermissions, { denied: GROUPS_V2_FEATURE_KEYS });
    }
  });

  it('should let a group admin list groups and manage the members of its own group, but not change the group', async () => {
    const ability = await build({ isBuilder: true }, { tj_admin_groups: [group()], tj_group: group() });
    expectFeatures(ability, GroupPermissions, {
      allowed: [FEATURE_KEY.LIST_GROUPS_V2, ...MEMBER_KEYS],
      denied: GROUP_WRITES,
    });
  });

  it('should give a group admin only read access to a default group it does not administer', async () => {
    const ability = await build(
      { isBuilder: true },
      { tj_admin_groups: [Object.assign(group(), { id: 'other' })], tj_group: group(GROUP_PERMISSIONS_TYPE.DEFAULT) }
    );
    expectFeatures(ability, GroupPermissions, {
      allowed: [FEATURE_KEY.GET_GROUP_V2, FEATURE_KEY.LIST_GROUP_USERS_V2],
      denied: [FEATURE_KEY.ADD_GROUP_USER_V2, FEATURE_KEY.REMOVE_GROUP_USER_V2, ...GROUP_WRITES],
    });
  });
});
