/** @group platform */
import { Ability } from '@casl/ability';
import { defineAppAbility } from 'src/modules/apps/ability/app.ability';
import { App } from 'src/entities/app.entity';
import { FEATURE_KEY, APP_TYPES } from 'src/modules/apps/constants';
import { MODULES } from 'src/modules/app/constants/modules';
import { UserAllPermissions } from 'src/modules/app/types';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { EntityNotFoundError } from 'typeorm';
import { buildPermissions, makeAbilityBuilder } from 'test-helper';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type FeatureAbility = Ability<[FEATURE_KEY, typeof App | 'all']>;

function buildAbility(permissions: Partial<UserAllPermissions>, appId?: string): FeatureAbility {
  const { can, build } = makeAbilityBuilder<FeatureAbility>();
  defineAppAbility(can as any, permissions as UserAllPermissions, appId);
  return build();
}

function makeModulePermissions(override: Partial<UserAllPermissions> = {}): UserAllPermissions {
  return buildPermissions({
    isBuilder: true,
    user: { id: 'user-1' } as any,
    resource: [{ resourceType: MODULES.MODULES }],
    userPermission: {
      isBuilder: true,
      [MODULES.APP]: {
        editableAppsId: [],
        isAllEditable: false,
        viewableAppsId: [],
        isAllViewable: false,
        hiddenAppsId: [],
        hideAll: false,
      },
      [MODULES.MODULES]: undefined,
    } as any,
    ...override,
  });
}

const MODULE_APP_ID = 'module-app-uuid-1';

// ---------------------------------------------------------------------------
// Tests — defineAppAbility (module resource type)
// ---------------------------------------------------------------------------

describe('defineAppAbility — MODULES.MODULES resource', () => {
  describe('Case 1: editable (editableAppsId includes appId)', () => {
    let ability: FeatureAbility;

    beforeEach(() => {
      const permissions = makeModulePermissions({
        userPermission: {
          ...makeModulePermissions().userPermission,
          [MODULES.MODULES]: {
            editableAppsId: [MODULE_APP_ID],
            isAllEditable: false,
            viewableAppsId: [],
            isAllViewable: false,
            hiddenAppsId: [],
            hideAll: false,
          },
        },
      });
      ability = buildAbility(permissions, MODULE_APP_ID);
    });

    it('can(UPDATE, App, appId) = true', () => {
      expect(ability.can(FEATURE_KEY.UPDATE, App, MODULE_APP_ID)).toBe(true);
    });

    it('can(VALIDATE_PRIVATE_APP_ACCESS, App, appId) = true', () => {
      expect(ability.can(FEATURE_KEY.VALIDATE_PRIVATE_APP_ACCESS, App, MODULE_APP_ID)).toBe(true);
    });
  });

  describe('Case 2: viewable-only (viewableAppsId includes appId, not in editable)', () => {
    let ability: FeatureAbility;

    beforeEach(() => {
      const permissions = makeModulePermissions({
        userPermission: {
          ...makeModulePermissions().userPermission,
          [MODULES.MODULES]: {
            editableAppsId: [],
            isAllEditable: false,
            viewableAppsId: [MODULE_APP_ID],
            isAllViewable: false,
            hiddenAppsId: [],
            hideAll: false,
          },
        },
      });
      ability = buildAbility(permissions, MODULE_APP_ID);
    });

    it('can(UPDATE, App, appId) = false', () => {
      expect(ability.can(FEATURE_KEY.UPDATE, App, MODULE_APP_ID)).toBe(false);
    });

    it('can(VALIDATE_PRIVATE_APP_ACCESS, App, appId) = true', () => {
      expect(ability.can(FEATURE_KEY.VALIDATE_PRIVATE_APP_ACCESS, App, MODULE_APP_ID)).toBe(true);
    });

    it('can(RELEASE, App, appId) = false — Build-with cannot release', () => {
      expect(ability.can(FEATURE_KEY.RELEASE, App, MODULE_APP_ID)).toBe(false);
    });
  });

  describe('Case 3: neither editable nor viewable', () => {
    let ability: FeatureAbility;

    beforeEach(() => {
      const permissions = makeModulePermissions({
        userPermission: {
          ...makeModulePermissions().userPermission,
          [MODULES.MODULES]: {
            editableAppsId: [],
            isAllEditable: false,
            viewableAppsId: [],
            isAllViewable: false,
            hiddenAppsId: [],
            hideAll: false,
          },
        },
      });
      ability = buildAbility(permissions, MODULE_APP_ID);
    });

    it('can(VALIDATE_PRIVATE_APP_ACCESS, App, appId) = false', () => {
      expect(ability.can(FEATURE_KEY.VALIDATE_PRIVATE_APP_ACCESS, App, MODULE_APP_ID)).toBe(false);
    });

    it('can(UPDATE, App, appId) = false', () => {
      expect(ability.can(FEATURE_KEY.UPDATE, App, MODULE_APP_ID)).toBe(false);
    });
  });

  describe('Case 4: isAllEditable = true', () => {
    let ability: FeatureAbility;

    beforeEach(() => {
      const permissions = makeModulePermissions({
        userPermission: {
          ...makeModulePermissions().userPermission,
          [MODULES.MODULES]: {
            editableAppsId: [],
            isAllEditable: true,
            viewableAppsId: [],
            isAllViewable: false,
            hiddenAppsId: [],
            hideAll: false,
          },
        },
      });
      ability = buildAbility(permissions, 'any-random-module-id');
    });

    it('can(UPDATE, App, anyId) = true', () => {
      expect(ability.can(FEATURE_KEY.UPDATE, App, 'any-random-module-id')).toBe(true);
    });

    it('can(VALIDATE_PRIVATE_APP_ACCESS, App, anyId) = true', () => {
      expect(ability.can(FEATURE_KEY.VALIDATE_PRIVATE_APP_ACCESS, App, 'any-random-module-id')).toBe(true);
    });
  });

  describe('Case 4b: isAllViewable = true (no editable flag)', () => {
    let ability: FeatureAbility;

    beforeEach(() => {
      const permissions = makeModulePermissions({
        userPermission: {
          ...makeModulePermissions().userPermission,
          [MODULES.MODULES]: {
            editableAppsId: [],
            isAllEditable: false,
            viewableAppsId: [],
            isAllViewable: true,
            hiddenAppsId: [],
            hideAll: false,
          },
        },
      });
      ability = buildAbility(permissions, 'any-random-module-id');
    });

    it('can(VALIDATE_PRIVATE_APP_ACCESS, App, anyId) = true', () => {
      expect(ability.can(FEATURE_KEY.VALIDATE_PRIVATE_APP_ACCESS, App, 'any-random-module-id')).toBe(true);
    });

    it('can(UPDATE, App, anyId) = false', () => {
      expect(ability.can(FEATURE_KEY.UPDATE, App, 'any-random-module-id')).toBe(false);
    });

    it('can(GET_ONE, App, anyId) = true', () => {
      expect(ability.can(FEATURE_KEY.GET_ONE, App, 'any-random-module-id')).toBe(true);
    });
  });

  describe('Case 5: admin — regression, full permissions unchanged', () => {
    let ability: FeatureAbility;

    beforeEach(() => {
      const permissions = makeModulePermissions({
        isAdmin: true,
        userPermission: {
          ...makeModulePermissions().userPermission,
          isAdmin: true,
          [MODULES.MODULES]: {
            editableAppsId: [],
            isAllEditable: false,
            viewableAppsId: [],
            isAllViewable: false,
            hiddenAppsId: [],
            hideAll: false,
          },
        },
      });
      ability = buildAbility(permissions, MODULE_APP_ID);
    });

    it('can(UPDATE, App, appId) = true', () => {
      expect(ability.can(FEATURE_KEY.UPDATE, App, MODULE_APP_ID)).toBe(true);
    });

    it('can(DELETE, App, appId) = true', () => {
      expect(ability.can(FEATURE_KEY.DELETE, App, MODULE_APP_ID)).toBe(true);
    });

    it('can(VALIDATE_PRIVATE_APP_ACCESS, App, appId) = true', () => {
      expect(ability.can(FEATURE_KEY.VALIDATE_PRIVATE_APP_ACCESS, App, MODULE_APP_ID)).toBe(true);
    });
  });

  describe('Case 6: non-module (FRONT_END) + viewable-only builder — regression', () => {
    let ability: FeatureAbility;

    beforeEach(() => {
      // resource = MODULES.APP, not MODULES.MODULES
      const permissions: UserAllPermissions = {
        superAdmin: false,
        isAdmin: false,
        isBuilder: true,
        isEndUser: false,
        user: { id: 'user-1' } as any,
        resource: [{ resourceType: MODULES.APP }],
        userPermission: {
          appCreate: false,
          appDelete: false,
          appRelease: false,
          appPromote: false,
          workflowCreate: false,
          workflowDelete: false,
          dataSourceCreate: false,
          dataSourceDelete: false,
          folderCreate: false,
          folderDelete: false,
          orgConstantCRUD: false,
          orgVariableCRUD: false,
          isAdmin: false,
          isBuilder: true,
          isEndUser: false,
          isSuperAdmin: false,
          [MODULES.APP]: {
            editableAppsId: [],
            isAllEditable: false,
            viewableAppsId: [MODULE_APP_ID],
            isAllViewable: false,
            hiddenAppsId: [],
            hideAll: false,
            environmentAccess: {
              development: false,
              staging: false,
              production: false,
              released: false,
            },
          },
        } as any,
      };
      ability = buildAbility(permissions, MODULE_APP_ID);
    });

    it('can(UPDATE, App, appId) = false — non-module viewable-only builder cannot edit', () => {
      expect(ability.can(FEATURE_KEY.UPDATE, App, MODULE_APP_ID)).toBe(false);
    });

    it('can(GET_BY_SLUG, App, appId) = true — non-module viewable-only builder can view', () => {
      expect(ability.can(FEATURE_KEY.GET_BY_SLUG, App, MODULE_APP_ID)).toBe(true);
    });

    // Pre-H2: non-module viewable builder without non-released env access
    // does NOT get VALIDATE_PRIVATE_APP_ACCESS (no hasNonReleasedAccess)
    it('can(VALIDATE_PRIVATE_APP_ACCESS, App, appId) = false — no env access, old behavior', () => {
      expect(ability.can(FEATURE_KEY.VALIDATE_PRIVATE_APP_ACCESS, App, MODULE_APP_ID)).toBe(false);
    });
  });
});

describe('defineAppAbility — PUT /apps/:id/release | RELEASE on a module', () => {
  const canRelease = ({ moduleRelease = false, editable = false }: { moduleRelease?: boolean; editable?: boolean }) =>
    buildAbility(
      makeModulePermissions({
        userPermission: {
          ...makeModulePermissions().userPermission,
          moduleRelease,
          [MODULES.MODULES]: {
            editableAppsId: editable ? [MODULE_APP_ID] : [],
            isAllEditable: false,
            viewableAppsId: editable ? [] : [MODULE_APP_ID],
            isAllViewable: false,
            hiddenAppsId: [],
            hideAll: false,
          },
        } as any,
      }),
      MODULE_APP_ID
    ).can(FEATURE_KEY.RELEASE, App);

  it('should deny RELEASE to a module editor without moduleRelease', () => {
    expect(canRelease({ editable: true })).toBe(false);
  });

  it('should allow RELEASE to a module editor with moduleRelease', () => {
    expect(canRelease({ editable: true, moduleRelease: true })).toBe(true);
  });

  it('should deny RELEASE with moduleRelease but Build-with only', () => {
    expect(canRelease({ moduleRelease: true })).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Tests — defineAppAbility, RELEASE on a front-end app
// ---------------------------------------------------------------------------

function makeAppReleasePermissions({
  appRelease = false,
  editable = [],
  viewable = [],
  isAllEditable = false,
}: {
  appRelease?: boolean;
  editable?: string[];
  viewable?: string[];
  isAllEditable?: boolean;
}): UserAllPermissions {
  return buildPermissions({
    isBuilder: true,
    user: { id: 'user-1' } as any,
    resource: [{ resourceType: MODULES.APP }],
    userPermission: {
      isBuilder: true,
      appRelease,
      [MODULES.APP]: {
        editableAppsId: editable,
        isAllEditable,
        viewableAppsId: viewable,
        isAllViewable: false,
        hiddenAppsId: [],
        hideAll: false,
      },
    } as any,
  });
}

const FRONT_END_APP_ID = 'app-uuid-1';

describe('defineAppAbility — PUT /apps/:id/release | RELEASE on a front-end app', () => {
  const canRelease = (who: Parameters<typeof makeAppReleasePermissions>[0]) =>
    buildAbility(makeAppReleasePermissions(who), FRONT_END_APP_ID).can(FEATURE_KEY.RELEASE, App);

  it('should let a builder with the release permission release an app they can edit', () => {
    expect(canRelease({ appRelease: true, editable: [FRONT_END_APP_ID] })).toBe(true);
  });

  it('should let a builder with the release permission release when all apps are editable', () => {
    expect(canRelease({ appRelease: true, isAllEditable: true })).toBe(true);
  });

  it('should refuse a builder with the release permission who can only view the app', () => {
    expect(canRelease({ appRelease: true, viewable: [FRONT_END_APP_ID] })).toBe(false);
  });

  it('should refuse a builder with the release permission and no access to the app', () => {
    expect(canRelease({ appRelease: true, editable: ['another-app'] })).toBe(false);
  });

  it('should refuse an editor without the release permission', () => {
    expect(canRelease({ editable: [FRONT_END_APP_ID] })).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Tests — validatePrivateAppAccess service behavior
// ---------------------------------------------------------------------------

import { AppsService } from 'src/modules/apps/service';
import { ValidateAppAccessResponseDto } from 'src/modules/apps/dto';

// Minimal mock of the ability object shape
function makeAbility(canUpdate: boolean, canGetBySlug: boolean) {
  return {
    can: (action: string, subject: any, id?: string) => {
      if (action === FEATURE_KEY.UPDATE) return canUpdate;
      if (action === FEATURE_KEY.GET_BY_SLUG) return canGetBySlug;
      return false;
    },
  } as any;
}

// Minimal mock app
function makeApp(type: APP_TYPES, id = MODULE_APP_ID, orgId = 'org-1') {
  return { id, slug: `slug-${id}`, type, organizationId: orgId } as any;
}

// Minimal mock service (bypass constructor DI)
function makeService() {
  const svc = Object.create(AppsService.prototype) as AppsService;
  // Stub versionRepository and appsUtilService to avoid real DB calls.
  // overlayAppMetadata mutates `app` in place with branch-scoped metadata in the real
  // implementation; a no-op is correct here since these cases don't assert on it.
  (svc as any).versionRepository = {};
  (svc as any).appsUtilService = { overlayAppMetadata: jest.fn().mockResolvedValue(undefined) };
  // folder-edit fallback hits the DB; these tests cover app-level ability only
  (svc as any).checkFolderEditPermission = jest.fn().mockResolvedValue(false);
  return svc;
}

describe('AppsService.validatePrivateAppAccess — module canEdit behavior', () => {
  let service: AppsService;

  beforeEach(() => {
    service = makeService();
  });

  describe('Case 7: Module + viewable-only + access_type=edit → success with canEdit:false', () => {
    it('returns response with canEdit:false instead of throwing', async () => {
      const ability = makeAbility(false, true); // no UPDATE, has GET_BY_SLUG
      const app = makeApp(APP_TYPES.MODULE);
      const user = { id: 'user-1' } as any;
      const dto = { accessType: 'edit' };

      const result = await service.validatePrivateAppAccess(app, ability, user, dto as any);

      expect(result).toBeInstanceOf(ValidateAppAccessResponseDto);
      expect((result as any).canEdit).toBe(false);
    });
  });

  describe('Case 8: Module + no permission + access_type=edit → ForbiddenException', () => {
    it('throws ForbiddenException', async () => {
      const ability = makeAbility(false, false); // no UPDATE, no GET_BY_SLUG
      const app = makeApp(APP_TYPES.MODULE);
      const user = { id: 'user-1' } as any;
      const dto = { accessType: 'edit' };

      await expect(service.validatePrivateAppAccess(app, ability, user, dto as any)).rejects.toBeInstanceOf(
        ForbiddenException
      );
    });
  });

  describe('Case 9: Non-module + viewable-only + access_type=edit → ForbiddenException (regression)', () => {
    it('throws ForbiddenException — non-module path unchanged', async () => {
      const ability = makeAbility(false, true); // no UPDATE, has GET_BY_SLUG
      const app = makeApp(APP_TYPES.FRONT_END);
      const user = { id: 'user-1' } as any;
      const dto = { accessType: 'edit' };

      await expect(service.validatePrivateAppAccess(app, ability, user, dto as any)).rejects.toBeInstanceOf(
        ForbiddenException
      );
    });
  });

  describe('Case 10: Module + build-with + preview params → resolves version and returns versionId', () => {
    it('falls through to version resolution and includes versionId in response', async () => {
      const ability = makeAbility(false, true); // no UPDATE, has GET_BY_SLUG
      const app = makeApp(APP_TYPES.MODULE);
      const user = { id: 'user-1' } as any;
      const fakeVersion = { id: 'ver-uuid', name: 'v1', currentEnvironmentId: 'env-uuid' };
      const fakeEnv = { id: 'env-uuid', name: 'development' };

      // Stub versionRepository and appsUtilService for the version-resolution path
      (service as any).versionRepository = {
        findByName: jest.fn().mockResolvedValue(fakeVersion),
      };
      (service as any).appsUtilService = {
        overlayAppMetadata: jest.fn().mockResolvedValue(undefined),
        validateVersionEnvironment: jest.fn().mockResolvedValue(fakeEnv),
        overlayAppMetadata: jest.fn().mockResolvedValue(undefined),
      };

      const dto = { accessType: 'view', versionName: 'v1', environmentName: 'development' };
      const result = await service.validatePrivateAppAccess(app, ability, user, dto as any);

      expect(result).toBeInstanceOf(ValidateAppAccessResponseDto);
      expect((result as any).versionId).toBe('ver-uuid');
      expect((result as any).environmentId).toBe('env-uuid');
      expect((result as any).canEdit).toBe(false);
    });

    it('still short-circuits without versionId when no preview params', async () => {
      const ability = makeAbility(false, true);
      const app = makeApp(APP_TYPES.MODULE);
      const user = { id: 'user-1' } as any;
      const dto = { accessType: 'edit' }; // no versionName / environmentName

      const result = await service.validatePrivateAppAccess(app, ability, user, dto as any);

      expect(result).toBeInstanceOf(ValidateAppAccessResponseDto);
      expect((result as any).canEdit).toBe(false);
      expect((result as any).versionId).toBeUndefined();
    });
  });
});

describe('AppsService.validatePrivateAppAccess — unknown version name', () => {
  const user = { id: 'user-1' } as any;
  const notFound = () => new EntityNotFoundError('AppVersion', { name: 'bogus' });
  const call = (service: AppsService, dto: object) =>
    service.validatePrivateAppAccess(makeApp(APP_TYPES.FRONT_END), makeAbility(true, true), user, dto as any);

  it('answers 404, not 500, when the name matches no version', async () => {
    const service = makeService();
    (service as any).versionRepository = {
      findByName: jest.fn().mockRejectedValue(notFound()),
      findOne: jest.fn().mockResolvedValue(null),
    };

    await expect(call(service, { versionName: 'bogus' })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('reports app-not-ready when the only version is a stub', async () => {
    const service = makeService();
    (service as any).versionRepository = {
      findByName: jest.fn().mockRejectedValue(notFound()),
      findOne: jest.fn().mockResolvedValue({ id: 'stub' }),
    };

    await expect(call(service, { versionName: 'bogus' })).rejects.toThrow('app-not-ready');
  });

  it('looks for the stub on the requested branch only', async () => {
    const service = makeService();
    const findOne = jest.fn().mockResolvedValue(null);
    (service as any).versionRepository = { findByName: jest.fn().mockRejectedValue(notFound()), findOne };

    await expect(call(service, { versionName: 'bogus', branchId: 'branch-1' })).rejects.toBeInstanceOf(
      NotFoundException
    );
    expect(findOne).toHaveBeenCalledWith({ where: { appId: expect.anything(), isStub: true, branchId: 'branch-1' } });
  });

  it("falls back to the user's remembered branch when the link names none", async () => {
    const service = makeService();
    const findOne = jest.fn().mockResolvedValue(null);
    (service as any).versionRepository = { findByName: jest.fn().mockRejectedValue(notFound()), findOne };
    const rememberedUser = { id: 'user-1', branchId: 'remembered-branch' } as any;

    await expect(
      service.validatePrivateAppAccess(makeApp(APP_TYPES.FRONT_END), makeAbility(true, true), rememberedUser, {
        versionName: 'bogus',
      } as any)
    ).rejects.toThrow("Couldn't found app version");
    expect(findOne).toHaveBeenCalledWith({
      where: { appId: expect.anything(), isStub: true, branchId: 'remembered-branch' },
    });
  });

  it('rethrows lookup errors that are not "not found"', async () => {
    const service = makeService();
    (service as any).versionRepository = { findByName: jest.fn().mockRejectedValue(new Error('db down')) };

    await expect(call(service, { versionName: 'bogus' })).rejects.toThrow('db down');
  });
});
