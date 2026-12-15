/** @group platform */
import { App } from '@entities/app.entity';
import { User } from '@entities/user.entity';
import { MODULES } from '@modules/app/constants/modules';
import { UserAllPermissions } from '@modules/app/types';
import { UserPermissions } from '@modules/ability/types';
import { APP_TYPES, FEATURE_KEY } from '@modules/apps/constants';
import { FeatureAbility } from '@modules/apps/ability';
import { defineAppAbility } from '@modules/apps/ability/app.ability';
import { defineWorkflowAbility } from '@modules/apps/ability/workflow.ability';
import { canViewAppV2, viewableAppIdsV2 } from '@modules/apps/ability/v2-visibility';
import { buildPermissions, expectFeatures, makeAbilityBuilder } from 'test-helper';

const APP_ID = 'app-1';
const OTHER_ID = 'app-2';
const USER_ID = 'u1';

type Overrides = Omit<Partial<UserAllPermissions>, 'userPermission'> & { userPermission?: Partial<UserPermissions> };

const permissionsFor = (overrides: Overrides) =>
  buildPermissions({
    user: { id: USER_ID } as User,
    resource: [{ resourceType: MODULES.APP }],
    ...overrides,
  } as unknown as Partial<UserAllPermissions>);

const appAbility = (overrides: Overrides, appId?: string, request?: Record<string, unknown>) => {
  const { can, build } = makeAbilityBuilder<FeatureAbility>();
  defineAppAbility(can, permissionsFor(overrides), appId, request);
  return build();
};

const workflowAbility = (overrides: Overrides, workflowId?: string) => {
  const { can, build } = makeAbilityBuilder<FeatureAbility>();
  defineWorkflowAbility(can, permissionsFor(overrides), workflowId);
  return build();
};

const appsBucket = (bucket: Record<string, unknown>) =>
  ({ [MODULES.APP]: { editableAppsId: [], viewableAppsId: [], ...bucket } }) as unknown as Partial<UserPermissions>;

const workflowsBucket = (bucket: Record<string, unknown>) =>
  ({
    [MODULES.WORKFLOWS]: { editableWorkflowsId: [], executableWorkflowsId: [], ...bucket },
  }) as unknown as Partial<UserPermissions>;

const APP_V2_WRITES = [FEATURE_KEY.CREATE_APP_V2, FEATURE_KEY.UPDATE_APP_V2, FEATURE_KEY.DELETE_APP_V2];

describe('Apps v2 ability | app rules shared with the dashboard', () => {
  it('should let a workspace admin do everything on both surfaces', () => {
    expectFeatures(appAbility({ isAdmin: true }, APP_ID), App, {
      allowed: [...APP_V2_WRITES, FEATURE_KEY.GET_APP_V2, FEATURE_KEY.LIST_APPS_V2, FEATURE_KEY.CREATE],
    });
  });

  it('should open the app and workflow lists to every member', () => {
    expectFeatures(appAbility({ isEndUser: true }), App, {
      allowed: [FEATURE_KEY.LIST_APPS_V2, FEATURE_KEY.LIST_WORKFLOWS_V2, FEATURE_KEY.GET],
      denied: APP_V2_WRITES,
    });
  });

  it('should tie app creation to app create on both surfaces', () => {
    const allowed = appAbility({ isBuilder: true, userPermission: { appCreate: true } });
    expectFeatures(allowed, App, { allowed: [FEATURE_KEY.CREATE, FEATURE_KEY.CREATE_APP_V2] });
    const denied = appAbility({ isBuilder: true, userPermission: { appCreate: false } });
    expectFeatures(denied, App, { denied: [FEATURE_KEY.CREATE, FEATURE_KEY.CREATE_APP_V2] });
  });

  it('should let an editor of the app update and read it, and delete it only with app delete', () => {
    const editor = { isBuilder: true, userPermission: appsBucket({ editableAppsId: [APP_ID] }) };
    expectFeatures(appAbility(editor, APP_ID), App, {
      allowed: [FEATURE_KEY.UPDATE_APP_V2, FEATURE_KEY.GET_APP_V2],
      denied: [FEATURE_KEY.DELETE_APP_V2],
    });
    const deleter = { ...editor, userPermission: { ...editor.userPermission, appDelete: true } };
    expectFeatures(appAbility(deleter, APP_ID), App, { allowed: [FEATURE_KEY.DELETE_APP_V2] });
  });

  it('should let the owner of an editable app delete it without app delete', () => {
    const editor = { isBuilder: true, userPermission: appsBucket({ editableAppsId: [APP_ID] }) };
    const ability = appAbility(editor, APP_ID, { tj_app: { id: APP_ID, userId: USER_ID, type: APP_TYPES.FRONT_END } });
    expectFeatures(ability, App, { allowed: [FEATURE_KEY.DELETE_APP_V2] });
  });

  it('should give a viewer of the app only the read', () => {
    const viewer = { isEndUser: true, userPermission: appsBucket({ viewableAppsId: [APP_ID] }) };
    expectFeatures(appAbility(viewer, APP_ID), App, {
      allowed: [FEATURE_KEY.GET_APP_V2],
      denied: [FEATURE_KEY.UPDATE_APP_V2, FEATURE_KEY.DELETE_APP_V2],
    });
  });

  it('should grant nothing on an app the caller has no permission for', () => {
    const editor = { isBuilder: true, userPermission: appsBucket({ editableAppsId: [OTHER_ID] }) };
    expectFeatures(appAbility(editor, APP_ID), App, {
      denied: [FEATURE_KEY.GET_APP_V2, FEATURE_KEY.UPDATE_APP_V2, FEATURE_KEY.DELETE_APP_V2],
    });
  });
});

describe('Workflows v2 ability | workflow rules shared with the dashboard', () => {
  const WORKFLOW_V2_KEYS = [
    FEATURE_KEY.GET_WORKFLOW_V2,
    FEATURE_KEY.UPDATE_WORKFLOW_V2,
    FEATURE_KEY.DELETE_WORKFLOW_V2,
  ];

  it('should let a workspace admin read, update and delete any workflow', () => {
    expectFeatures(workflowAbility({ isAdmin: true }, APP_ID), App, { allowed: WORKFLOW_V2_KEYS });
  });

  it('should let an editor update and read the workflow, and delete it only with workflow delete', () => {
    const editor = { isBuilder: true, userPermission: workflowsBucket({ editableWorkflowsId: [APP_ID] }) };
    expectFeatures(workflowAbility(editor, APP_ID), App, {
      allowed: [FEATURE_KEY.GET_WORKFLOW_V2, FEATURE_KEY.UPDATE_WORKFLOW_V2],
      denied: [FEATURE_KEY.DELETE_WORKFLOW_V2],
    });
    const deleter = { ...editor, userPermission: { ...editor.userPermission, workflowDelete: true } };
    expectFeatures(workflowAbility(deleter, APP_ID), App, { allowed: [FEATURE_KEY.DELETE_WORKFLOW_V2] });
  });

  it('should give a member who can only run the workflow the read', () => {
    const runner = { isEndUser: true, userPermission: workflowsBucket({ executableWorkflowsId: [APP_ID] }) };
    expectFeatures(workflowAbility(runner, APP_ID), App, {
      allowed: [FEATURE_KEY.GET_WORKFLOW_V2, FEATURE_KEY.LIST_WORKFLOWS_V2],
      denied: [FEATURE_KEY.UPDATE_WORKFLOW_V2, FEATURE_KEY.DELETE_WORKFLOW_V2],
    });
  });

  it('should grant nothing beyond the list on a workflow the caller has no permission for', () => {
    expectFeatures(workflowAbility({ isBuilder: true, userPermission: workflowsBucket({}) }, APP_ID), App, {
      allowed: [FEATURE_KEY.LIST_WORKFLOWS_V2],
      denied: WORKFLOW_V2_KEYS,
    });
  });
});

describe('Apps v2 visibility | what a PAT owner may see', () => {
  const permissions = (overrides: Record<string, unknown>) => overrides as unknown as UserPermissions;

  it('should let admins and super admins see every resource', () => {
    for (const type of Object.values(APP_TYPES)) {
      expect(viewableAppIdsV2(permissions({ isAdmin: true }), type)).toBeNull();
      expect(viewableAppIdsV2(permissions({ isSuperAdmin: true }), type)).toBeNull();
    }
  });

  it('should see every app with all-view or all-edit, else the union of editable and viewable ids', () => {
    expect(viewableAppIdsV2(permissions(appsBucket({ isAllViewable: true })), APP_TYPES.FRONT_END)).toBeNull();
    expect(viewableAppIdsV2(permissions(appsBucket({ isAllEditable: true })), APP_TYPES.FRONT_END)).toBeNull();
    const ids = viewableAppIdsV2(
      permissions(appsBucket({ editableAppsId: ['a', 'b'], viewableAppsId: ['b', 'c'] })),
      APP_TYPES.FRONT_END
    );
    expect(ids?.sort()).toEqual(['a', 'b', 'c']);
  });

  it('should read modules from the module bucket, not the app bucket', () => {
    const appViewer = permissions(appsBucket({ isAllViewable: true }));
    expect(viewableAppIdsV2(appViewer, APP_TYPES.MODULE)).toEqual([]);
    const moduleEditor = permissions({ [MODULES.MODULES]: { editableAppsId: ['m1'], viewableAppsId: [] } });
    expect(viewableAppIdsV2(moduleEditor, APP_TYPES.MODULE)).toEqual(['m1']);
  });

  it('should see workflows the caller can edit or run', () => {
    expect(viewableAppIdsV2(permissions(workflowsBucket({ isAllExecutable: true })), APP_TYPES.WORKFLOW)).toBeNull();
    const ids = viewableAppIdsV2(
      permissions(workflowsBucket({ editableWorkflowsId: ['w1'], executableWorkflowsId: ['w2'] })),
      APP_TYPES.WORKFLOW
    );
    expect(ids?.sort()).toEqual(['w1', 'w2']);
    expect(viewableAppIdsV2(permissions({}), APP_TYPES.WORKFLOW)).toEqual([]);
  });

  it('should judge one resource by its own type', () => {
    const workflowRunner = permissions(workflowsBucket({ executableWorkflowsId: [APP_ID] }));
    expect(canViewAppV2(workflowRunner, { id: APP_ID, type: APP_TYPES.WORKFLOW })).toBe(true);
    expect(canViewAppV2(workflowRunner, { id: APP_ID, type: APP_TYPES.FRONT_END })).toBe(false);
  });
});
