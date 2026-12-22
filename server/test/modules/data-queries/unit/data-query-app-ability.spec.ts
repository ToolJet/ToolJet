/// <reference types="jest" />
import { AbilityBuilder, Ability } from '@casl/ability';
import { defineDataQueryAppAbility } from '@modules/data-queries/ability/app/data-query-app.ability';
import { FeatureAbility } from '@modules/data-queries/ability/app/index';
import { FEATURE_KEY } from '@modules/data-queries/constants';
import { MODULES } from '@modules/app/constants/modules';
import { APP_TYPES } from '@modules/apps/constants';
import { App } from '@entities/app.entity';
import { buildPermissions, makeAbilityBuilder, expectFeatures } from 'test-helper';
import { UserAllPermissions } from '@modules/app/types';

const makeBuilder = () => makeAbilityBuilder<FeatureAbility>();

const makeApp = (overrides: Partial<App> = {}): App =>
  ({ id: 'app-1', isPublic: false, type: APP_TYPES.FRONT_END, ...overrides }) as App;

const EDIT_ACTIONS = [
  FEATURE_KEY.GET,
  FEATURE_KEY.UPDATE,
  FEATURE_KEY.UPDATE_DATA_SOURCE,
  FEATURE_KEY.UPDATE_ONE,
  FEATURE_KEY.RUN_EDITOR,
  FEATURE_KEY.RUN_VIEWER,
  FEATURE_KEY.PREVIEW,
  FEATURE_KEY.DELETE,
  FEATURE_KEY.CREATE,
];
// View-only never includes RUN_EDITOR / PREVIEW: running a non-released version needs edit access.
const VIEW_ONLY_ACTIONS = [FEATURE_KEY.GET, FEATURE_KEY.RUN_VIEWER];

/** @group platform */
describe('defineDataQueryAppAbility', () => {
  describe('public app', () => {
    it('grants RUN_VIEWER on a public app with no other permissions', () => {
      const perms = buildPermissions();
      const { can, build } = makeBuilder();
      defineDataQueryAppAbility(can, perms, makeApp({ isPublic: true }));
      const ability = build();

      expectFeatures(ability, App, {
        allowed: [FEATURE_KEY.RUN_VIEWER],
        denied: [FEATURE_KEY.GET, FEATURE_KEY.UPDATE],
      });
    });

    it('grants nothing on a non-public app with no permissions', () => {
      const perms = buildPermissions();
      const { can, build } = makeBuilder();
      defineDataQueryAppAbility(can, perms, makeApp({ isPublic: false }));
      const ability = build();

      expectFeatures(ability, App, { denied: [...EDIT_ACTIONS, FEATURE_KEY.RUN_VIEWER] });
    });
  });

  describe('admin / superAdmin bypass', () => {
    it('grants full CRUD + run actions to isAdmin regardless of granular permissions', () => {
      const perms = buildPermissions({ isAdmin: true });
      const { can, build } = makeBuilder();
      defineDataQueryAppAbility(can, perms, makeApp());
      const ability = build();

      expectFeatures(ability, App, { allowed: EDIT_ACTIONS });
    });

    it('grants full CRUD + run actions to superAdmin regardless of granular permissions', () => {
      const perms = buildPermissions({ superAdmin: true });
      const { can, build } = makeBuilder();
      defineDataQueryAppAbility(can, perms, makeApp());
      const ability = build();

      expectFeatures(ability, App, { allowed: EDIT_ACTIONS });
    });
  });

  describe('module permissions (MODULES.MODULES bucket)', () => {
    it('grants full edit+run bucket when isAllEditable is true for a MODULE app', () => {
      const perms = buildPermissions({ userPermission: { [MODULES.MODULES]: { isAllEditable: true } } as any });
      const { can, build } = makeBuilder();
      defineDataQueryAppAbility(can, perms, makeApp({ type: APP_TYPES.MODULE }));
      const ability = build();

      expectFeatures(ability, App, { allowed: EDIT_ACTIONS });
    });

    it('grants full edit+run bucket when the user has global moduleCreate, even on an unrelated module', () => {
      const perms = buildPermissions({ userPermission: { moduleCreate: true } as any });
      const { can, build } = makeBuilder();
      defineDataQueryAppAbility(can, perms, makeApp({ type: APP_TYPES.MODULE }));
      const ability = build();

      expectFeatures(ability, App, { allowed: EDIT_ACTIONS });
    });

    it('does not grant module edit actions from a plain isBuilder flag with no granular module permissions', () => {
      const perms = buildPermissions({ isBuilder: true });
      const { can, build } = makeBuilder();
      defineDataQueryAppAbility(can, perms, makeApp({ type: APP_TYPES.MODULE }));
      const ability = build();

      expectFeatures(ability, App, { denied: EDIT_ACTIONS });
    });

    it('resolves a MODULE app against MODULES.MODULES, not MODULES.APP — an APP-bucket grant does not apply', () => {
      const perms = buildPermissions({ userPermission: { [MODULES.APP]: { isAllEditable: true } } as any });
      const { can, build } = makeBuilder();
      defineDataQueryAppAbility(can, perms, makeApp({ type: APP_TYPES.MODULE }));
      const ability = build();

      expectFeatures(ability, App, { denied: EDIT_ACTIONS });
    });
  });

  describe('editable-app grants (isAllEditable / appCreate / appDelete)', () => {
    it('grants full edit+run bucket when isAllEditable is true', () => {
      const perms = buildPermissions({ userPermission: { [MODULES.APP]: { isAllEditable: true } } as any });
      const { can, build } = makeBuilder();
      defineDataQueryAppAbility(can, perms, makeApp());
      const ability = build();

      expectFeatures(ability, App, { allowed: EDIT_ACTIONS });
    });

    it('grants full edit+run bucket when the user has global appCreate, even on an unrelated app', () => {
      const perms = buildPermissions({ userPermission: { appCreate: true } as any });
      const { can, build } = makeBuilder();
      defineDataQueryAppAbility(can, perms, makeApp());
      const ability = build();

      expectFeatures(ability, App, { allowed: EDIT_ACTIONS });
    });

    it('grants full edit+run bucket when the user has global appDelete, even on an unrelated app', () => {
      const perms = buildPermissions({ userPermission: { appDelete: true } as any });
      const { can, build } = makeBuilder();
      defineDataQueryAppAbility(can, perms, makeApp());
      const ability = build();

      expectFeatures(ability, App, { allowed: EDIT_ACTIONS });
    });
  });

  describe('granular editableAppsId', () => {
    it('grants the edit+run bucket when the app id is in editableAppsId', () => {
      const perms = buildPermissions({
        userPermission: { [MODULES.APP]: { editableAppsId: ['app-1'] } } as any,
      });
      const { can, build } = makeBuilder();
      defineDataQueryAppAbility(can, perms, makeApp({ id: 'app-1' }));
      const ability = build();

      expectFeatures(ability, App, { allowed: EDIT_ACTIONS });
    });

    it('denies the edit bucket when the app id is not in editableAppsId', () => {
      const perms = buildPermissions({
        userPermission: { [MODULES.APP]: { editableAppsId: ['some-other-app'] } } as any,
      });
      const { can, build } = makeBuilder();
      defineDataQueryAppAbility(can, perms, makeApp({ id: 'app-1' }));
      const ability = build();

      expectFeatures(ability, App, { denied: EDIT_ACTIONS });
    });
  });

  describe('view-only grants (isAllViewable / viewableAppsId)', () => {
    it('grants view-only actions when isAllViewable is true', () => {
      const perms = buildPermissions({ userPermission: { [MODULES.APP]: { isAllViewable: true } } as any });
      const { can, build } = makeBuilder();
      defineDataQueryAppAbility(can, perms, makeApp());
      const ability = build();

      expectFeatures(ability, App, {
        allowed: VIEW_ONLY_ACTIONS,
        denied: [FEATURE_KEY.UPDATE, FEATURE_KEY.DELETE, FEATURE_KEY.CREATE],
      });
    });

    it('grants view-only actions when the app id is in viewableAppsId', () => {
      const perms = buildPermissions({
        userPermission: { [MODULES.APP]: { viewableAppsId: ['app-1'] } } as any,
      });
      const { can, build } = makeBuilder();
      defineDataQueryAppAbility(can, perms, makeApp({ id: 'app-1' }));
      const ability = build();

      expectFeatures(ability, App, { allowed: VIEW_ONLY_ACTIONS, denied: [FEATURE_KEY.UPDATE, FEATURE_KEY.DELETE] });
    });

    it('denies view-only actions when the app id is not in viewableAppsId', () => {
      const perms = buildPermissions({
        userPermission: { [MODULES.APP]: { viewableAppsId: ['some-other-app'] } } as any,
      });
      const { can, build } = makeBuilder();
      defineDataQueryAppAbility(can, perms, makeApp({ id: 'app-1' }));
      const ability = build();

      expectFeatures(ability, App, { denied: VIEW_ONLY_ACTIONS });
    });
  });

  describe('end user fallback', () => {
    it('grants a plain end user nothing on a regular app with no granular permissions', () => {
      const perms = buildPermissions({ isEndUser: true });
      const { can, build } = makeBuilder();
      defineDataQueryAppAbility(can, perms, makeApp());
      const ability = build();

      expectFeatures(ability, App, {
        denied: [...VIEW_ONLY_ACTIONS, FEATURE_KEY.UPDATE, FEATURE_KEY.DELETE, FEATURE_KEY.CREATE],
      });
    });

    it('grants a plain end user nothing on a module app unless a parent app embedding it is passed in', () => {
      const perms = buildPermissions({ isEndUser: true });
      const { can, build } = makeBuilder();
      defineDataQueryAppAbility(can, perms, makeApp({ type: APP_TYPES.MODULE }));
      const ability = build();

      expectFeatures(ability, App, {
        denied: [...VIEW_ONLY_ACTIONS, FEATURE_KEY.UPDATE, FEATURE_KEY.DELETE, FEATURE_KEY.CREATE],
      });
    });
  });
});

// ---------------------------------------------------------------------------
// Regression coverage for two bugs in defineDataQueryAppAbility:
//  1. `app?.type === MODULE && isBuilder` unconditionally granted full data-query
//     CRUD on every module's queries — stale bypass predating module granular
//     permissions.
//  2. Permissions were always read from MODULES.APP even for module-type apps,
//     instead of resolving MODULES.MODULES (the bucket module granular
//     permissions actually populate).
// ---------------------------------------------------------------------------

function buildAbility(permissions: Partial<UserAllPermissions>, app: App, versionIsSaved = false): FeatureAbility {
  const { can, build } = new AbilityBuilder<FeatureAbility>(Ability as any);
  defineDataQueryAppAbility(can as any, permissions as UserAllPermissions, app, [], versionIsSaved);
  return build();
}

function baseUserPermission() {
  return {
    appCreate: false,
    appDelete: false,
    moduleCreate: false,
    moduleDelete: false,
    isAdmin: false,
    isBuilder: true,
    isEndUser: false,
    isSuperAdmin: false,
  };
}

function makePermissions(overrides: Partial<UserAllPermissions> = {}): UserAllPermissions {
  return {
    superAdmin: false,
    isAdmin: false,
    isBuilder: true,
    isEndUser: false,
    user: { id: 'user-1' } as any,
    resource: [{ resourceType: MODULES.MODULES }],
    userPermission: baseUserPermission() as any,
    ...overrides,
  };
}

function moduleAppInstance(id: string): App {
  const a = new App();
  (a as any).id = id;
  (a as any).type = APP_TYPES.MODULE;
  return a;
}

describe('defineDataQueryAppAbility — module apps', () => {
  it('builder with NO module data-source permissions cannot CREATE/UPDATE/DELETE queries on a module', () => {
    const ability = buildAbility(makePermissions(), moduleAppInstance('mod-1'));
    expect(ability.can(FEATURE_KEY.CREATE, App)).toBe(false);
    expect(ability.can(FEATURE_KEY.UPDATE, App)).toBe(false);
    expect(ability.can(FEATURE_KEY.DELETE, App)).toBe(false);
  });

  it('builder with moduleCreate=true CAN CREATE queries on a module (moduleCreate, not appCreate, gates it)', () => {
    const permissions = makePermissions({
      userPermission: { ...baseUserPermission(), moduleCreate: true } as any,
    });
    const ability = buildAbility(permissions, moduleAppInstance('mod-1'));
    expect(ability.can(FEATURE_KEY.CREATE, App)).toBe(true);
  });

  it('builder with appCreate=true (front-end bucket) does NOT get module query access', () => {
    const permissions = makePermissions({
      userPermission: { ...baseUserPermission(), appCreate: true } as any,
    });
    const ability = buildAbility(permissions, moduleAppInstance('mod-1'));
    expect(ability.can(FEATURE_KEY.CREATE, App)).toBe(false);
  });

  it('builder with MODULES.isAllEditable=true CAN edit queries on a module', () => {
    const permissions = makePermissions({
      userPermission: {
        ...baseUserPermission(),
        [MODULES.MODULES]: { isAllEditable: true, editableAppsId: [], isAllViewable: false, viewableAppsId: [] },
      } as any,
    });
    const ability = buildAbility(permissions, moduleAppInstance('mod-1'));
    expect(ability.can(FEATURE_KEY.UPDATE, App)).toBe(true);
  });

  it('admin can always CRUD queries on a module regardless of granular permissions', () => {
    const permissions = makePermissions({
      isAdmin: true,
      userPermission: { ...baseUserPermission(), isAdmin: true } as any,
    });
    const ability = buildAbility(permissions, moduleAppInstance('mod-1'));
    expect(ability.can(FEATURE_KEY.DELETE, App)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Viewer runs (POST /data-queries/:id/run): an end user may run a query only through an app
// they can open. Role alone must never grant it — a blanket `isEndUser` grant used to let an end
// user run (and keep polling) queries of apps they had no access to, or had lost access to.
// ---------------------------------------------------------------------------

function frontEndAppInstance(id: string, overrides: Partial<App> = {}): App {
  return Object.assign(new App(), { id, type: APP_TYPES.FRONT_END, ...overrides });
}

function appBucket(overrides: Record<string, unknown> = {}) {
  return { isAllEditable: false, editableAppsId: [], isAllViewable: false, viewableAppsId: [], ...overrides };
}

function endUserPermissions(appPermissions = appBucket(), resourceType = MODULES.APP): UserAllPermissions {
  return makePermissions({
    isBuilder: false,
    isEndUser: true,
    resource: [{ resourceType }],
    userPermission: {
      ...baseUserPermission(),
      isBuilder: false,
      isEndUser: true,
      [MODULES.APP]: appPermissions,
      [MODULES.MODULES]: appBucket(),
    } as any,
  });
}

const VIEWER_RUN = [FEATURE_KEY.GET, FEATURE_KEY.RUN_VIEWER];
// Builder-only: the run and preview routes for a version that is not the released one.
const BUILDER_ONLY = [FEATURE_KEY.RUN_EDITOR, FEATURE_KEY.PREVIEW, FEATURE_KEY.UPDATE_ONE, FEATURE_KEY.UPDATE];

describe('defineDataQueryAppAbility — end-user viewer runs', () => {
  describe('front-end app', () => {
    it('denies running queries of an app the end user has not been granted', () => {
      const ability = buildAbility(
        endUserPermissions(appBucket({ viewableAppsId: ['other-app'] })),
        frontEndAppInstance('app-1')
      );
      VIEWER_RUN.forEach((feature) => expect(ability.can(feature, App)).toBe(false));
    });

    it('denies an end user with no app grants at all (e.g. after the grant was removed)', () => {
      const ability = buildAbility(endUserPermissions(), frontEndAppInstance('app-1'));
      expect(ability.can(FEATURE_KEY.RUN_VIEWER, App)).toBe(false);
    });

    it('allows running queries of an app in the end user viewable apps', () => {
      const ability = buildAbility(
        endUserPermissions(appBucket({ viewableAppsId: ['app-1'] })),
        frontEndAppInstance('app-1')
      );
      VIEWER_RUN.forEach((feature) => expect(ability.can(feature, App)).toBe(true));
    });

    it('never lets a view-only user run or preview a draft (no RUN_EDITOR / PREVIEW)', () => {
      const viewOnly = buildAbility(
        endUserPermissions(appBucket({ viewableAppsId: ['app-1'] })),
        frontEndAppInstance('app-1')
      );
      const viewAll = buildAbility(
        endUserPermissions(appBucket({ isAllViewable: true })),
        frontEndAppInstance('app-1')
      );
      [viewOnly, viewAll].forEach((ability) =>
        BUILDER_ONLY.forEach((feature) => expect(ability.can(feature, App)).toBe(false))
      );
    });

    it('lets a view-only user run (not preview) a saved version through the builder run route', () => {
      const viewOnly = buildAbility(
        endUserPermissions(appBucket({ viewableAppsId: ['app-1'] })),
        frontEndAppInstance('app-1'),
        true
      );
      const viewAll = buildAbility(
        endUserPermissions(appBucket({ isAllViewable: true })),
        frontEndAppInstance('app-1'),
        true
      );
      [viewOnly, viewAll].forEach((ability) => {
        expect(ability.can(FEATURE_KEY.RUN_EDITOR, App)).toBe(true);
        [FEATURE_KEY.PREVIEW, FEATURE_KEY.UPDATE_ONE, FEATURE_KEY.UPDATE].forEach((feature) =>
          expect(ability.can(feature, App)).toBe(false)
        );
      });
    });

    it('does not let a saved version unlock anything for a user with no grant on the app', () => {
      const ability = buildAbility(
        endUserPermissions(appBucket({ viewableAppsId: ['other-app'] })),
        frontEndAppInstance('app-1'),
        true
      );
      [...VIEWER_RUN, ...BUILDER_ONLY].forEach((feature) => expect(ability.can(feature, App)).toBe(false));
    });

    it('lets a user who can edit only another app neither run nor preview this one', () => {
      const ability = buildAbility(
        endUserPermissions(appBucket({ editableAppsId: ['other-app'] })),
        frontEndAppInstance('app-1')
      );
      [...VIEWER_RUN, ...BUILDER_ONLY].forEach((feature) => expect(ability.can(feature, App)).toBe(false));
    });

    it('lets an app editor run and preview the draft through the builder routes', () => {
      const ability = buildAbility(
        endUserPermissions(appBucket({ editableAppsId: ['app-1'] })),
        frontEndAppInstance('app-1')
      );
      [FEATURE_KEY.RUN_EDITOR, FEATURE_KEY.PREVIEW, FEATURE_KEY.RUN_VIEWER].forEach((feature) =>
        expect(ability.can(feature, App)).toBe(true)
      );
    });

    it('allows running queries when the end user can view all apps', () => {
      const ability = buildAbility(
        endUserPermissions(appBucket({ isAllViewable: true })),
        frontEndAppInstance('app-1')
      );
      expect(ability.can(FEATURE_KEY.RUN_VIEWER, App)).toBe(true);
    });

    it('allows a viewer run of a public app without any grant, but nothing more', () => {
      const ability = buildAbility(endUserPermissions(), frontEndAppInstance('app-1', { isPublic: true }));
      expect(ability.can(FEATURE_KEY.RUN_VIEWER, App)).toBe(true);
      expect(ability.can(FEATURE_KEY.RUN_EDITOR, App)).toBe(false);
    });
  });

  describe('module embedded in an app', () => {
    const run = (
      appPermissions: ReturnType<typeof appBucket>,
      parents: { id: string; isPublic: boolean }[],
      versionIsSaved = false
    ) => {
      const { can, build } = new AbilityBuilder<FeatureAbility>(Ability as any);
      defineDataQueryAppAbility(
        can as any,
        endUserPermissions(appPermissions, MODULES.MODULES),
        moduleAppInstance('mod-1'),
        parents,
        versionIsSaved
      );
      return build();
    };

    it('allows running a module query through a parent app the end user can view', () => {
      const ability = run(appBucket({ viewableAppsId: ['parent-1'] }), [
        { id: 'parent-1', isPublic: false },
        { id: 'parent-2', isPublic: false },
      ]);
      VIEWER_RUN.forEach((feature) => expect(ability.can(feature, App)).toBe(true));
    });

    it('allows running a module query through a public parent app', () => {
      const ability = run(appBucket(), [{ id: 'parent-1', isPublic: true }]);
      expect(ability.can(FEATURE_KEY.RUN_VIEWER, App)).toBe(true);
    });

    it('denies a module query when no parent app embedding it is viewable', () => {
      const ability = run(appBucket({ viewableAppsId: ['unrelated-app'] }), [{ id: 'parent-1', isPublic: false }]);
      VIEWER_RUN.forEach((feature) => expect(ability.can(feature, App)).toBe(false));
    });

    it('denies a module query when the module is not embedded in any released app', () => {
      const ability = run(appBucket({ isAllViewable: true }), []);
      expect(ability.can(FEATURE_KEY.RUN_VIEWER, App)).toBe(false);
    });

    it('allows previewing a saved module version through a parent app the end user can view', () => {
      const ability = run(appBucket({ viewableAppsId: ['parent-1'] }), [{ id: 'parent-1', isPublic: false }], true);
      expect(ability.can(FEATURE_KEY.RUN_EDITOR, App)).toBe(true);
      expect(ability.can(FEATURE_KEY.PREVIEW, App)).toBe(false);
    });

    it('denies the preview run of a draft module version through a parent app', () => {
      const ability = run(appBucket({ viewableAppsId: ['parent-1'] }), [{ id: 'parent-1', isPublic: false }]);
      expect(ability.can(FEATURE_KEY.RUN_EDITOR, App)).toBe(false);
    });

    it('denies the preview run of a saved module version when no parent app is viewable', () => {
      const ability = run(appBucket(), [{ id: 'parent-1', isPublic: false }], true);
      expect(ability.can(FEATURE_KEY.RUN_EDITOR, App)).toBe(false);
    });

    it('never grants editing a module query through a parent app', () => {
      const ability = run(appBucket({ editableAppsId: ['parent-1'] }), [{ id: 'parent-1', isPublic: false }]);
      expect(ability.can(FEATURE_KEY.UPDATE, App)).toBe(false);
      expect(ability.can(FEATURE_KEY.CREATE, App)).toBe(false);
    });
  });
});
