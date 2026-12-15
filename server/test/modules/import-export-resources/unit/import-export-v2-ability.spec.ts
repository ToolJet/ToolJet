/** @group platform */
import { App } from '@entities/app.entity';
import { User } from '@entities/user.entity';
import { MODULES } from '@modules/app/constants/modules';
import { UserAllPermissions } from '@modules/app/types';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { UserPermissions } from '@modules/ability/types';
import { APP_TYPES } from '@modules/apps/constants';
import { FEATURE_KEY } from '@modules/import-export-resources/constants';
import { FeatureAbility, FeatureAbilityFactory } from '@modules/import-export-resources/ability/app';
import { buildAbilityViaFactory, expectFeatures } from 'test-helper';

const RESOURCE_ID = 'resource-1';

const buildAbility = (
  overrides: Omit<Partial<UserAllPermissions>, 'userPermission'> & { userPermission?: Partial<UserPermissions> },
  request: Record<string, unknown>
) =>
  buildAbilityViaFactory<FeatureAbility>(
    new FeatureAbilityFactory({} as AbilityService),
    { isBuilder: true, user: { id: 'u1' } as User, ...overrides } as unknown as Partial<UserAllPermissions>,
    { moduleName: MODULES.IMPORT_EXPORT_RESOURCES, features: [] },
    request
  );

const exportRequest = (type: APP_TYPES) => ({
  body: {},
  tj_app: { id: RESOURCE_ID, type },
  tj_export_app_types: { [RESOURCE_ID]: type },
});

const importRequest = (type?: APP_TYPES) => ({ body: { definition: { appV2: { name: 'Imported', type } } } });

const EXPORT_V2 = [FEATURE_KEY.EXPORT_APP_V2, FEATURE_KEY.EXPORT_WORKFLOW_V2];
const IMPORT_V2 = [FEATURE_KEY.IMPORT_APP_V2, FEATURE_KEY.IMPORT_WORKFLOW_V2];

describe('App and Workflow import/export v2 ability | rules shared with the dashboard', () => {
  it('should let a workspace admin export any path resource and import', async () => {
    const ability = await buildAbility({ isAdmin: true }, { ...exportRequest(APP_TYPES.WORKFLOW), ...importRequest() });
    expectFeatures(ability, App, { allowed: [...EXPORT_V2, ...IMPORT_V2] });
  });

  it('should export an app with app create and edit on that app', async () => {
    const permissions = {
      userPermission: {
        appCreate: true,
        [MODULES.APP]: { editableAppsId: [RESOURCE_ID], viewableAppsId: [] },
      } as unknown as Partial<UserPermissions>,
    };
    expectFeatures(await buildAbility(permissions, exportRequest(APP_TYPES.FRONT_END)), App, {
      allowed: [FEATURE_KEY.EXPORT_APP_V2],
    });

    const viewOnly = {
      userPermission: {
        appCreate: true,
        [MODULES.APP]: { editableAppsId: [], viewableAppsId: [RESOURCE_ID] },
      } as unknown as Partial<UserPermissions>,
    };
    expectFeatures(await buildAbility(viewOnly, exportRequest(APP_TYPES.FRONT_END)), App, {
      denied: [FEATURE_KEY.EXPORT_APP_V2],
    });
  });

  it('should export a workflow with workflow create and edit on that workflow, whatever the app rights', async () => {
    const workflowEditor = {
      userPermission: {
        workflowCreate: true,
        [MODULES.WORKFLOWS]: { editableWorkflowsId: [RESOURCE_ID], executableWorkflowsId: [] },
      } as unknown as Partial<UserPermissions>,
    };
    expectFeatures(await buildAbility(workflowEditor, exportRequest(APP_TYPES.WORKFLOW)), App, {
      allowed: [FEATURE_KEY.EXPORT_WORKFLOW_V2],
    });

    const appEditor = {
      userPermission: {
        appCreate: true,
        [MODULES.APP]: { isAllEditable: true, editableAppsId: [], viewableAppsId: [] },
      } as unknown as Partial<UserPermissions>,
    };
    expectFeatures(await buildAbility(appEditor, exportRequest(APP_TYPES.WORKFLOW)), App, {
      denied: [FEATURE_KEY.EXPORT_WORKFLOW_V2],
    });
  });

  it('should deny export when no path resource was resolved', async () => {
    expectFeatures(await buildAbility({ userPermission: { appCreate: true } }, { body: {} }), App, {
      denied: EXPORT_V2,
    });
  });

  it('should gate app and workflow import on app create', async () => {
    expectFeatures(
      await buildAbility({ userPermission: { appCreate: true } }, importRequest(APP_TYPES.WORKFLOW)),
      App,
      {
        allowed: IMPORT_V2,
      }
    );
    expectFeatures(
      await buildAbility(
        { userPermission: { appCreate: false, workflowCreate: true } },
        importRequest(APP_TYPES.WORKFLOW)
      ),
      App,
      { denied: IMPORT_V2 }
    );
  });

  it('should gate a module definition on module create instead', async () => {
    expectFeatures(await buildAbility({ userPermission: { appCreate: true } }, importRequest(APP_TYPES.MODULE)), App, {
      denied: [FEATURE_KEY.IMPORT_APP_V2],
    });
  });
});
