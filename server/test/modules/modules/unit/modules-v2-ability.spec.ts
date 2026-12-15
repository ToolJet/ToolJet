/** @group platform */
import { App } from '@entities/app.entity';
import { User } from '@entities/user.entity';
import { MODULES } from '@modules/app/constants/modules';
import { UserAllPermissions } from '@modules/app/types';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { UserPermissions } from '@modules/ability/types';
import { FEATURE_KEY } from '@modules/modules/constants';
import { FeatureAbility, FeatureAbilityFactory } from '@modules/modules/ability';
import { buildAbilityViaFactory, expectFeatures } from 'test-helper';

const USER_ID = 'u1';
const MODULE_ID = 'module-1';

const pathModule = (userId = 'someone-else') => Object.assign(new App(), { id: MODULE_ID, userId });

const buildAbility = (
  overrides: Omit<Partial<UserAllPermissions>, 'userPermission'> & { userPermission?: Partial<UserPermissions> },
  request: Record<string, unknown> = {}
) =>
  buildAbilityViaFactory<FeatureAbility>(
    new FeatureAbilityFactory({} as AbilityService),
    {
      isBuilder: true,
      user: { id: USER_ID } as User,
      resource: [{ resourceType: MODULES.MODULES }],
      ...overrides,
    } as unknown as Partial<UserAllPermissions>,
    { moduleName: MODULES.MODULES, features: [] },
    request
  );

const moduleBucket = (bucket: Record<string, unknown>) =>
  ({ [MODULES.MODULES]: { editableAppsId: [], viewableAppsId: [], ...bucket } }) as unknown as Partial<UserPermissions>;

describe('Modules v2 ability | module rules shared with the dashboard', () => {
  it('should let a workspace admin use every Modules v2 route', async () => {
    const ability = await buildAbility({ isAdmin: true }, { tj_app: pathModule() });
    expectFeatures(ability, App, {
      allowed: [
        FEATURE_KEY.CREATE_MODULE_V2,
        FEATURE_KEY.IMPORT_MODULE_V2,
        FEATURE_KEY.UPDATE_MODULE_V2,
        FEATURE_KEY.DELETE_MODULE_V2,
        FEATURE_KEY.EXPORT_MODULE_V2,
        FEATURE_KEY.LIST_MODULES_V2,
        FEATURE_KEY.GET_MODULE_V2,
      ],
    });
  });

  it('should open list and get to every member, leaving visibility to the 404 and the list filter', async () => {
    const ability = await buildAbility({ isBuilder: false, isEndUser: true }, { tj_app: pathModule() });
    expectFeatures(ability, App, {
      allowed: [FEATURE_KEY.LIST_MODULES_V2, FEATURE_KEY.GET_MODULE_V2],
      denied: [FEATURE_KEY.CREATE_MODULE_V2, FEATURE_KEY.UPDATE_MODULE_V2, FEATURE_KEY.DELETE_MODULE_V2],
    });
  });

  it('should tie create and import to module create on both surfaces', async () => {
    const allowed = await buildAbility({ userPermission: { moduleCreate: true } });
    expectFeatures(allowed, App, {
      allowed: [
        FEATURE_KEY.CREATE_MODULE,
        FEATURE_KEY.CREATE_MODULE_V2,
        FEATURE_KEY.IMPORT_MODULE,
        FEATURE_KEY.IMPORT_MODULE_V2,
      ],
    });
    const denied = await buildAbility({ userPermission: { moduleCreate: false } });
    expectFeatures(denied, App, { denied: [FEATURE_KEY.CREATE_MODULE_V2, FEATURE_KEY.IMPORT_MODULE_V2] });
  });

  it('should let the owner update and delete their module without module permissions', async () => {
    const ability = await buildAbility({}, { tj_app: pathModule(USER_ID) });
    expectFeatures(ability, App, { allowed: [FEATURE_KEY.UPDATE_MODULE_V2, FEATURE_KEY.DELETE_MODULE_V2] });
  });

  it('should let an editor of the module update it but delete it only with module delete', async () => {
    const editor = { userPermission: moduleBucket({ editableAppsId: [MODULE_ID] }) };
    expectFeatures(await buildAbility(editor, { tj_app: pathModule() }), App, {
      allowed: [FEATURE_KEY.UPDATE_MODULE_V2],
      denied: [FEATURE_KEY.DELETE_MODULE_V2],
    });
    const deleter = { userPermission: { ...editor.userPermission, moduleDelete: true } };
    expectFeatures(await buildAbility(deleter, { tj_app: pathModule() }), App, {
      allowed: [FEATURE_KEY.DELETE_MODULE_V2],
    });
  });

  it('should deny update and delete of another member’s module without permissions', async () => {
    expectFeatures(await buildAbility({}, { tj_app: pathModule() }), App, {
      denied: [FEATURE_KEY.UPDATE_MODULE_V2, FEATURE_KEY.DELETE_MODULE_V2],
    });
  });

  it('should allow export of the path module only with module create and edit on that module', async () => {
    const editAndCreate = { userPermission: { moduleCreate: true, ...moduleBucket({ editableAppsId: [MODULE_ID] }) } };
    expectFeatures(await buildAbility(editAndCreate, { tj_app: pathModule() }), App, {
      allowed: [FEATURE_KEY.EXPORT_MODULE_V2],
    });

    const editOnly = { userPermission: moduleBucket({ editableAppsId: [MODULE_ID] }) };
    expectFeatures(await buildAbility(editOnly, { tj_app: pathModule() }), App, {
      denied: [FEATURE_KEY.EXPORT_MODULE_V2],
    });

    const createOnly = { userPermission: { moduleCreate: true, ...moduleBucket({}) } };
    expectFeatures(await buildAbility(createOnly, { tj_app: pathModule() }), App, {
      denied: [FEATURE_KEY.EXPORT_MODULE_V2],
    });
  });
});
