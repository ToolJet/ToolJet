/** @group platform */
import { FeatureAbilityFactory, OrganizationConstantAbility } from '@modules/organization-constants/ability';
import { FEATURE_KEY } from '@modules/organization-constants/constants';
import { OrganizationConstant } from '@entities/organization_constants.entity';
import { buildAbilityViaFactory, expectFeatures } from 'test-helper';

const factory = new FeatureAbilityFactory(null as never);
const build = (permissions: Record<string, unknown>) =>
  buildAbilityViaFactory<OrganizationConstantAbility>(factory, permissions);

const READS = [FEATURE_KEY.LIST_CONSTANTS_V2, FEATURE_KEY.GET_CONSTANT_V2];
const WRITES = [FEATURE_KEY.CREATE_CONSTANT_V2, FEATURE_KEY.UPDATE_CONSTANT_V2, FEATURE_KEY.DELETE_CONSTANT_V2];

describe('Workspace Constants v2 ability | the dashboard constants rules, applied to the v2 keys', () => {
  it('should let admins, super admins and the workspace constants permission write', async () => {
    for (const role of [
      { isAdmin: true },
      { superAdmin: true },
      { isBuilder: true, userPermission: { orgConstantCRUD: true } },
    ]) {
      expectFeatures(await build(role), OrganizationConstant, { allowed: [...WRITES, ...READS] });
    }
  });

  it('should let any other member read, but not write', async () => {
    for (const role of [{ isBuilder: true }, { isEndUser: true }]) {
      expectFeatures(await build(role), OrganizationConstant, { allowed: READS, denied: WRITES });
    }
  });
});
