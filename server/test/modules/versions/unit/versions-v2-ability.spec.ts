/** @group platform */
import { FeatureAbility, FeatureAbilityFactory } from '@modules/versions/ability/index';
import { FEATURE_KEY, VERSION_V2_FEATURES } from '@modules/versions/constants';
import {
  FeatureAbility as AppFeatureAbility,
  FeatureAbilityFactory as AppFeatureAbilityFactory,
} from '@modules/apps/ability/index';
import { FEATURE_KEY as APP_FEATURE_KEY, RELEASE_VERSION_V2_FEATURES, APP_TYPES } from '@modules/apps/constants';
import { MODULES } from '@modules/app/constants/modules';
import { DEFAULT_USER_APPS_PERMISSIONS, DEFAULT_USER_WORKFLOW_PERMISSIONS } from '@modules/ability/constants';
import { App } from '@entities/app.entity';
import { buildAbilityViaFactory, expectFeatures } from 'test-helper';

const versionFactory = new FeatureAbilityFactory(null as never, null as never);
const appFactory = new AppFeatureAbilityFactory(null as never);

const RESOURCE_ID = 'resource-1';
const BUCKET: Record<APP_TYPES, MODULES> = {
  [APP_TYPES.FRONT_END]: MODULES.APP,
  [APP_TYPES.MODULE]: MODULES.MODULES,
  [APP_TYPES.WORKFLOW]: MODULES.WORKFLOWS,
};

const buildVersions = (type: APP_TYPES, permissions: Record<string, unknown> = {}) =>
  buildAbilityViaFactory<FeatureAbility>(
    versionFactory,
    { resource: [{ resourceType: BUCKET[type] }], ...permissions },
    undefined,
    { tj_resource_id: RESOURCE_ID }
  );

const v2 = (type: APP_TYPES) => VERSION_V2_FEATURES[type];
const editKeys = (type: APP_TYPES) => [v2(type).create, v2(type).update, v2(type).save, v2(type).delete];
const readKeys = (type: APP_TYPES) => [v2(type).list, v2(type).get];
const allKeys = (type: APP_TYPES) => [...readKeys(type), ...editKeys(type), v2(type).promote];

const appBucket = (overrides: Record<string, unknown>) => ({
  [MODULES.APP]: { ...DEFAULT_USER_APPS_PERMISSIONS, ...overrides },
});
const moduleBucket = (overrides: Record<string, unknown>) => ({
  [MODULES.MODULES]: { ...DEFAULT_USER_APPS_PERMISSIONS, ...overrides },
});
const workflowBucket = (overrides: Record<string, unknown>) => ({
  [MODULES.WORKFLOWS]: { ...DEFAULT_USER_WORKFLOW_PERMISSIONS, ...overrides },
});

describe('Versions v2 ability | each dashboard grant also grants its External API v2 keys', () => {
  it('should map every v2 key to exactly one dashboard grant', () => {
    const v2Keys = Object.values(VERSION_V2_FEATURES).flatMap((keys) => Object.values(keys));
    expect(v2Keys).toHaveLength(21);
    expect(new Set(v2Keys).size).toBe(21);
  });

  for (const type of [APP_TYPES.FRONT_END, APP_TYPES.MODULE, APP_TYPES.WORKFLOW]) {
    it(`should let a workspace admin and a super admin manage ${type} versions`, async () => {
      for (const role of [{ isAdmin: true }, { superAdmin: true }]) {
        expectFeatures(await buildVersions(type, role), App, { allowed: allKeys(type) });
      }
    });
  }

  it('should deny every version route to a member with no grant on the app', async () => {
    expectFeatures(await buildVersions(APP_TYPES.FRONT_END), App, { denied: allKeys(APP_TYPES.FRONT_END) });
  });

  describe('apps', () => {
    it('should let an editor of the app create, edit, save and delete, but promote only with the promote permission', async () => {
      const editor = await buildVersions(APP_TYPES.FRONT_END, {
        userPermission: appBucket({ editableAppsId: [RESOURCE_ID] }),
      });
      expectFeatures(editor, App, {
        allowed: [...readKeys(APP_TYPES.FRONT_END), ...editKeys(APP_TYPES.FRONT_END)],
        denied: [v2(APP_TYPES.FRONT_END).promote],
      });

      const promoter = await buildVersions(APP_TYPES.FRONT_END, {
        userPermission: { appPromote: true, ...appBucket({ editableAppsId: [RESOURCE_ID] }) },
      });
      expectFeatures(promoter, App, { allowed: [v2(APP_TYPES.FRONT_END).promote, FEATURE_KEY.PROMOTE] });
    });

    it('should let a viewer of the app only list and read its versions', async () => {
      const viewer = await buildVersions(APP_TYPES.FRONT_END, {
        userPermission: appBucket({ viewableAppsId: [RESOURCE_ID] }),
      });
      expectFeatures(viewer, App, {
        allowed: readKeys(APP_TYPES.FRONT_END),
        denied: [...editKeys(APP_TYPES.FRONT_END), v2(APP_TYPES.FRONT_END).promote],
      });
    });

    it('should not let an editor of another app touch this one', async () => {
      const ability = await buildVersions(APP_TYPES.FRONT_END, {
        userPermission: appBucket({ editableAppsId: ['another-app'] }),
      });
      expectFeatures(ability, App, { denied: allKeys(APP_TYPES.FRONT_END) });
    });
  });

  describe('modules', () => {
    it('should let any non-builder member read module versions but not change them', async () => {
      const ability = await buildVersions(APP_TYPES.MODULE);
      expectFeatures(ability, App, {
        allowed: readKeys(APP_TYPES.MODULE),
        denied: [...editKeys(APP_TYPES.MODULE), v2(APP_TYPES.MODULE).promote],
      });
    });

    it('should let a builder with edit on the module manage and promote its versions', async () => {
      const ability = await buildVersions(APP_TYPES.MODULE, {
        isBuilder: true,
        userPermission: moduleBucket({ editableAppsId: [RESOURCE_ID] }),
      });
      expectFeatures(ability, App, { allowed: allKeys(APP_TYPES.MODULE) });
    });

    it('should leave a builder with only build-with access read-only', async () => {
      const ability = await buildVersions(APP_TYPES.MODULE, {
        isBuilder: true,
        userPermission: moduleBucket({ viewableAppsId: [RESOURCE_ID] }),
      });
      expectFeatures(ability, App, {
        allowed: readKeys(APP_TYPES.MODULE),
        denied: [...editKeys(APP_TYPES.MODULE), v2(APP_TYPES.MODULE).promote],
      });
    });
  });

  describe('workflows', () => {
    it('should let an editor of the workflow manage and promote its versions', async () => {
      const ability = await buildVersions(APP_TYPES.WORKFLOW, {
        userPermission: workflowBucket({ editableWorkflowsId: [RESOURCE_ID] }),
      });
      expectFeatures(ability, App, { allowed: allKeys(APP_TYPES.WORKFLOW) });
    });

    it('should not let a member who can only run the workflow read or change its versions', async () => {
      const ability = await buildVersions(APP_TYPES.WORKFLOW, {
        userPermission: workflowBucket({ executableWorkflowsId: [RESOURCE_ID] }),
      });
      expectFeatures(ability, App, { denied: allKeys(APP_TYPES.WORKFLOW) });
    });
  });
});

describe('Versions v2 ability | release follows the dashboard release permission', () => {
  const RELEASE_V2 = Object.values(RELEASE_VERSION_V2_FEATURES);
  const buildApps = (permissions: Record<string, unknown>) =>
    buildAbilityViaFactory<AppFeatureAbility>(
      appFactory,
      { resource: [{ resourceType: MODULES.APP }], ...permissions },
      undefined,
      { tj_resource_id: RESOURCE_ID }
    );

  it('should let a workspace admin release on both surfaces', async () => {
    expectFeatures(await buildApps({ isAdmin: true }), App, { allowed: [APP_FEATURE_KEY.RELEASE, ...RELEASE_V2] });
  });

  it('should let a member with the release permission release on both surfaces', async () => {
    expectFeatures(await buildApps({ userPermission: { appRelease: true } }), App, {
      allowed: [APP_FEATURE_KEY.RELEASE, ...RELEASE_V2],
    });
  });

  it('should deny release to a member without the release permission', async () => {
    expectFeatures(await buildApps({ userPermission: appBucket({ editableAppsId: [RESOURCE_ID] }) }), App, {
      denied: [APP_FEATURE_KEY.RELEASE, ...RELEASE_V2],
    });
  });
});
