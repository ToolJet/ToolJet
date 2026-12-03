/** @group platform */
import { App } from 'src/entities/app.entity';
import { FEATURE_KEY } from 'src/modules/modules/constants';
import { MODULES } from 'src/modules/app/constants/modules';
import { UserAllPermissions } from 'src/modules/app/types';
import { FeatureAbility, FeatureAbilityFactory, requestedModuleIds } from 'src/modules/modules/ability';
import { buildAbilityViaFactory, buildPermissions } from 'test-helper';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Pass `request` to simulate the HTTP request object carrying `tj_app` (set by
 * ValidAppGuard). The factory resolves ownership/ID checks at build time using
 * request.tj_app, so tests that exercise the guard call shape (ability.can with
 * a string resourceId) MUST supply the right tj_app here.
 */
function buildAbility(
  permissions: Partial<UserAllPermissions>,
  request?: { tj_app?: App } | Record<string, unknown>
): Promise<FeatureAbility> {
  const factory = new FeatureAbilityFactory({ resourceActionsPermission: jest.fn() } as any);
  return buildAbilityViaFactory<FeatureAbility>(factory, permissions, { moduleName: '', features: [] }, request);
}

function makePermissions(overrides: Partial<UserAllPermissions> = {}): UserAllPermissions {
  return buildPermissions({
    isBuilder: true,
    user: { id: 'user-1' } as any,
    resource: [{ resourceType: MODULES.MODULES }],
    ...overrides,
  });
}

function appInstance(id: string, userId?: string): App {
  const a = new App();
  (a as any).id = id;
  if (userId !== undefined) (a as any).userId = userId;
  return a;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('FeatureAbilityFactory — modules ability', () => {
  describe('CREATE_MODULE', () => {
    it('builder WITH moduleCreate=true → can CREATE_MODULE', async () => {
      const permissions = makePermissions({
        userPermission: { moduleCreate: true } as any,
      });
      const ability = await buildAbility(permissions);
      expect(ability.can(FEATURE_KEY.CREATE_MODULE, App)).toBe(true);
    });

    it('builder WITHOUT moduleCreate, not admin → cannot CREATE_MODULE', async () => {
      const permissions = makePermissions({
        userPermission: { moduleCreate: false } as any,
      });
      const ability = await buildAbility(permissions);
      expect(ability.can(FEATURE_KEY.CREATE_MODULE, App)).toBe(false);
    });

    it('admin → can CREATE_MODULE regardless of moduleCreate flag', async () => {
      const permissions = makePermissions({
        isAdmin: true,
        userPermission: { isAdmin: true, moduleCreate: false } as any,
      });
      const ability = await buildAbility(permissions);
      expect(ability.can(FEATURE_KEY.CREATE_MODULE, App)).toBe(true);
    });
  });

  describe('DELETE_MODULE', () => {
    it('builder WITH moduleDelete=true → can DELETE_MODULE (any app)', async () => {
      const permissions = makePermissions({
        userPermission: { moduleDelete: true } as any,
      });
      const ability = await buildAbility(permissions);
      expect(ability.can(FEATURE_KEY.DELETE_MODULE, App)).toBe(true);
    });

    it('builder WITHOUT moduleDelete, not admin, no tj_app → cannot DELETE_MODULE at class level', async () => {
      // No request.tj_app — factory emits no rule, so class-level check is false.
      const permissions = makePermissions({
        user: { id: 'user-1' } as any,
        userPermission: { moduleDelete: false } as any,
      });
      const ability = await buildAbility(permissions);
      expect(ability.can(FEATURE_KEY.DELETE_MODULE, App)).toBe(false);
    });

    it('builder WITHOUT moduleDelete, tj_app.userId !== user.id → cannot DELETE_MODULE', async () => {
      // tj_app present but owned by someone else — still denied.
      const permissions = makePermissions({
        user: { id: 'user-1' } as any,
        userPermission: { moduleDelete: false } as any,
      });
      const ability = await buildAbility(permissions, { tj_app: appInstance('mod-xyz', 'other-user') });
      expect(ability.can(FEATURE_KEY.DELETE_MODULE, App)).toBe(false);
      // Guard call shape: string resourceId must also be false (no conditional rule emitted)
      expect(ability.can(FEATURE_KEY.DELETE_MODULE, App, 'mod-xyz')).toBe(false);
    });

    it('admin WITHOUT moduleDelete → can DELETE_MODULE', async () => {
      const permissions = makePermissions({
        isAdmin: true,
        userPermission: { isAdmin: true, moduleDelete: false } as any,
      });
      const ability = await buildAbility(permissions);
      expect(ability.can(FEATURE_KEY.DELETE_MODULE, App)).toBe(true);
    });

    it('builder WITHOUT moduleDelete, tj_app.userId === user.id → can DELETE_MODULE (owner)', async () => {
      const userId = 'user-1';
      const permissions = makePermissions({
        user: { id: userId } as any,
        userPermission: { moduleDelete: false } as any,
      });
      // Pass tj_app so factory resolves ownership at build time → unconditional can()
      const ability = await buildAbility(permissions, { tj_app: appInstance('mod-abc', userId) });
      expect(ability.can(FEATURE_KEY.DELETE_MODULE, App)).toBe(true);
      // Guard call shape (string resourceId) must also pass
      expect(ability.can(FEATURE_KEY.DELETE_MODULE, App, 'mod-abc')).toBe(true);
    });

    it('builder WITHOUT moduleDelete, tj_app.userId !== user.id → cannot DELETE_MODULE (not owner)', async () => {
      const permissions = makePermissions({
        user: { id: 'user-1' } as any,
        userPermission: { moduleDelete: false } as any,
      });
      const ability = await buildAbility(permissions, { tj_app: appInstance('mod-abc', 'other-user') });
      expect(ability.can(FEATURE_KEY.DELETE_MODULE, App)).toBe(false);
      // Guard call shape: string resourceId must also be false
      expect(ability.can(FEATURE_KEY.DELETE_MODULE, App, 'mod-abc')).toBe(false);
    });

    describe('guard call shape — string resourceId (C1 regression)', () => {
      it('no moduleDelete + no ownership → false even with string resourceId', async () => {
        const permissions = makePermissions({
          user: { id: 'user-1' } as any,
          userPermission: { moduleDelete: false } as any,
        });
        // This is the exact call the base AbilityGuard makes: ability.can(feature, App, "uuid")
        const ability = await buildAbility(permissions, { tj_app: appInstance('any-uuid', 'other-user') });
        expect(ability.can(FEATURE_KEY.DELETE_MODULE, App, 'any-uuid')).toBe(false);
      });

      it('owner → true with string resourceId matching tj_app', async () => {
        const userId = 'user-1';
        const permissions = makePermissions({
          user: { id: userId } as any,
          userPermission: { moduleDelete: false } as any,
        });
        const ability = await buildAbility(permissions, { tj_app: appInstance('owned-uuid', userId) });
        expect(ability.can(FEATURE_KEY.DELETE_MODULE, App, 'owned-uuid')).toBe(true);
      });
    });
  });

  describe('UPDATE_MODULE', () => {
    it('builder with editableAppsId=[abc], tj_app.id=abc → can UPDATE_MODULE', async () => {
      const permissions = makePermissions({
        userPermission: {
          [MODULES.MODULES]: {
            editableAppsId: ['abc'],
            isAllEditable: false,
            viewableAppsId: [],
            isAllViewable: false,
            hiddenAppsId: [],
            hideAll: false,
          },
        } as any,
      });
      // Factory resolves editableAppsId.includes(tjApp.id) at build time
      const ability = await buildAbility(permissions, { tj_app: appInstance('abc') });
      expect(ability.can(FEATURE_KEY.UPDATE_MODULE, App)).toBe(true);
      // Guard call shape
      expect(ability.can(FEATURE_KEY.UPDATE_MODULE, App, 'abc')).toBe(true);
    });

    it('builder with editableAppsId=[abc], tj_app.id=xyz → cannot UPDATE_MODULE (C2 regression)', async () => {
      const permissions = makePermissions({
        userPermission: {
          [MODULES.MODULES]: {
            editableAppsId: ['abc'],
            isAllEditable: false,
            viewableAppsId: [],
            isAllViewable: false,
            hiddenAppsId: [],
            hideAll: false,
          },
        } as any,
      });
      // tj_app.id=xyz is NOT in editableAppsId → must be denied
      const ability = await buildAbility(permissions, { tj_app: appInstance('xyz', 'other-user') });
      expect(ability.can(FEATURE_KEY.UPDATE_MODULE, App)).toBe(false);
      // Guard call shape: string resourceId must also be false
      expect(ability.can(FEATURE_KEY.UPDATE_MODULE, App, 'xyz')).toBe(false);
    });

    it('builder with isAllEditable=true → can UPDATE_MODULE any App', async () => {
      const permissions = makePermissions({
        userPermission: {
          [MODULES.MODULES]: {
            editableAppsId: [],
            isAllEditable: true,
            viewableAppsId: [],
            isAllViewable: false,
            hiddenAppsId: [],
            hideAll: false,
          },
        } as any,
      });
      // isAllEditable → unconditional without needing tj_app
      const ability = await buildAbility(permissions);
      expect(ability.can(FEATURE_KEY.UPDATE_MODULE, App)).toBe(true);
    });

    it('builder with empty editableAppsId, no tj_app → cannot UPDATE_MODULE', async () => {
      const permissions = makePermissions({
        userPermission: {
          [MODULES.MODULES]: {
            editableAppsId: [],
            isAllEditable: false,
            viewableAppsId: [],
            isAllViewable: false,
            hiddenAppsId: [],
            hideAll: false,
          },
        } as any,
      });
      const ability = await buildAbility(permissions);
      expect(ability.can(FEATURE_KEY.UPDATE_MODULE, App)).toBe(false);
    });

    it('builder with editableAppsId=[], tj_app owned by user → can UPDATE_MODULE (owner fallback)', async () => {
      const userId = 'user-1';
      const permissions = makePermissions({
        user: { id: userId } as any,
        userPermission: {
          [MODULES.MODULES]: {
            editableAppsId: [],
            isAllEditable: false,
            viewableAppsId: [],
            isAllViewable: false,
            hiddenAppsId: [],
            hideAll: false,
          },
        } as any,
      });
      const ability = await buildAbility(permissions, { tj_app: appInstance('mod-owned', userId) });
      expect(ability.can(FEATURE_KEY.UPDATE_MODULE, App)).toBe(true);
    });

    describe('guard call shape — string resourceId (C2 regression)', () => {
      it('non-empty editableAppsId but wrong app → false even with string resourceId', async () => {
        const permissions = makePermissions({
          userPermission: {
            [MODULES.MODULES]: {
              editableAppsId: ['abc'],
              isAllEditable: false,
              viewableAppsId: [],
              isAllViewable: false,
              hiddenAppsId: [],
              hideAll: false,
            },
          } as any,
        });
        // tj_app.id=xyz (not in editableAppsId) → no rule emitted → false
        const ability = await buildAbility(permissions, { tj_app: appInstance('xyz', 'other-user') });
        expect(ability.can(FEATURE_KEY.UPDATE_MODULE, App, 'xyz')).toBe(false);
      });
    });
  });

  describe('CLONE/EXPORT/IMPORT', () => {
    // CLONE/IMPORT create a new module, so they're gated on moduleCreate (like CREATE_MODULE)
    // rather than plain isBuilder — see the CREATE/UPDATE/DELETE_MODULE describe blocks above.
    // EXPORT matches /v2/resources/export: module-create + edit on each requested module.
    const exportRequest = (body: Record<string, unknown>, moduleIds = ['m1']) =>
      ({ body, tj_requested_module_ids: moduleIds }) as any;
    const withModules = (overrides: Record<string, unknown>, editableAppsId: string[], isAllEditable = false) =>
      makePermissions({
        userPermission: {
          ...overrides,
          [MODULES.MODULES]: { isAllEditable, editableAppsId },
        } as any,
      });

    it('builder WITHOUT moduleCreate → cannot CLONE/EXPORT/IMPORT', async () => {
      const ability = await buildAbility(withModules({}, ['m1']), exportRequest({ app: [{ id: 'm1' }] }));
      expect(ability.can(FEATURE_KEY.CLONE_MODULE, App)).toBe(false);
      expect(ability.can(FEATURE_KEY.EXPORT_MODULE, App)).toBe(false);
      expect(ability.can(FEATURE_KEY.IMPORT_MODULE, App)).toBe(false);
    });

    it('builder WITH moduleCreate and edit on the module → can CLONE/EXPORT/IMPORT', async () => {
      const ability = await buildAbility(
        withModules({ moduleCreate: true }, ['m1']),
        exportRequest({ app: [{ id: 'm1' }] })
      );
      expect(ability.can(FEATURE_KEY.CLONE_MODULE, App)).toBe(true);
      expect(ability.can(FEATURE_KEY.EXPORT_MODULE, App)).toBe(true);
      expect(ability.can(FEATURE_KEY.IMPORT_MODULE, App)).toBe(true);
    });

    it('builder WITH moduleCreate → cannot EXPORT a module it cannot edit, or an id that is not a module', async () => {
      const notEditable = await buildAbility(
        withModules({ moduleCreate: true }, ['m1']),
        exportRequest({ app: [{ id: 'm2' }] }, ['m2'])
      );
      expect(notEditable.can(FEATURE_KEY.EXPORT_MODULE, App)).toBe(false);

      const notModule = await buildAbility(
        withModules({ moduleCreate: true }, [], true),
        exportRequest({ app: [{ id: 'front-end-app' }] }, [])
      );
      expect(notModule.can(FEATURE_KEY.EXPORT_MODULE, App)).toBe(false);
    });

    it('builder WITH moduleCreate → cannot CLONE a module it cannot edit, or an id that is not a module', async () => {
      const notEditable = await buildAbility(
        withModules({ moduleCreate: true }, ['m1']),
        exportRequest({ app: [{ id: 'm2', name: 'copy' }] }, ['m2'])
      );
      expect(notEditable.can(FEATURE_KEY.CLONE_MODULE, App)).toBe(false);
      // Creating and importing do not read an existing module, so they stay allowed.
      expect(notEditable.can(FEATURE_KEY.CREATE_MODULE, App)).toBe(true);
      expect(notEditable.can(FEATURE_KEY.IMPORT_MODULE, App)).toBe(true);

      const notModule = await buildAbility(
        withModules({ moduleCreate: true }, [], true),
        exportRequest({ app: [{ id: 'front-end-app', name: 'copy' }] }, [])
      );
      expect(notModule.can(FEATURE_KEY.CLONE_MODULE, App)).toBe(false);
    });

    it('admin → can CLONE/EXPORT without a per-module grant', async () => {
      const ability = await buildAbility(
        makePermissions({ isAdmin: true, userPermission: { isAdmin: true } as any }),
        exportRequest({ app: [{ id: 'm9' }] }, ['m9'])
      );
      expect(ability.can(FEATURE_KEY.CLONE_MODULE, App)).toBe(true);
      expect(ability.can(FEATURE_KEY.EXPORT_MODULE, App)).toBe(true);
    });

    it('builder WITH moduleCreate but WITHOUT tjdbCRUD → cannot EXPORT a module with its tables', async () => {
      const ability = await buildAbility(
        withModules({ moduleCreate: true }, ['m1']),
        exportRequest({ app: [{ id: 'm1' }], tooljet_database: [{ table_id: 't1' }] })
      );
      expect(ability.can(FEATURE_KEY.EXPORT_MODULE, App)).toBe(false);
    });

    it('end-user (isBuilder=false, not admin) → cannot CLONE/EXPORT/IMPORT', async () => {
      const permissions = makePermissions({
        isBuilder: false,
        isEndUser: true,
        userPermission: { isBuilder: false, isEndUser: true } as any,
      });
      const ability = await buildAbility(permissions);
      expect(ability.can(FEATURE_KEY.CLONE_MODULE, App)).toBe(false);
      expect(ability.can(FEATURE_KEY.EXPORT_MODULE, App)).toBe(false);
      expect(ability.can(FEATURE_KEY.IMPORT_MODULE, App)).toBe(false);
    });
  });

  describe('update body shape', () => {
    // PUT /modules/:id sends `app` as an object ({ app: { name } }), not the export/clone array.
    it('does not throw and grants UPDATE to an editor when body.app is an object', async () => {
      const permissions = makePermissions({
        userPermission: { [MODULES.MODULES]: { editableAppsId: ['mod-1'], isAllEditable: false } } as any,
      });
      const ability = await buildAbility(permissions, {
        tj_app: appInstance('mod-1', 'other-user'),
        body: { app: { name: 'renamed' } },
      });
      expect(ability.can(FEATURE_KEY.UPDATE_MODULE, App, 'mod-1')).toBe(true);
    });
  });

  describe('requestedModuleIds', () => {
    it.each([
      ['an export/clone array', { app: [{ id: 'm1' }, { id: 'm2', name: 'x' }] }, ['m1', 'm2']],
      ['an update object', { app: { name: 'renamed' } }, []],
      ['entries without a string id', { app: [null, {}, { id: 7 }, { id: 'm3' }] }, ['m3']],
      ['no body', undefined, []],
    ])('reads %s', (_label, body, expected) => {
      expect(requestedModuleIds(body)).toEqual(expected);
    });
  });

  describe('superAdmin', () => {
    it('superAdmin → can all module actions', async () => {
      const permissions = makePermissions({
        superAdmin: true,
        userPermission: { isSuperAdmin: true } as any,
      });
      const ability = await buildAbility(permissions);
      expect(ability.can(FEATURE_KEY.CREATE_MODULE, App)).toBe(true);
      expect(ability.can(FEATURE_KEY.DELETE_MODULE, App)).toBe(true);
      expect(ability.can(FEATURE_KEY.UPDATE_MODULE, App)).toBe(true);
      expect(ability.can(FEATURE_KEY.CLONE_MODULE, App)).toBe(true);
    });
  });
});
