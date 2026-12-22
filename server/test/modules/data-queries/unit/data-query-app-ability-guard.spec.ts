// server/test/modules/data-queries/unit/data-query-app-ability-guard.spec.ts
import { FeatureAbilityGuard } from '@modules/data-queries/ability/app/guard';
import { App } from '@entities/app.entity';
import { MODULES } from '@modules/app/constants/modules';
import { APP_TYPES } from '@modules/apps/constants';
import { FEATURE_KEY } from '@modules/data-queries/constants';

/** @group platform */
describe('data-queries app FeatureAbilityGuard', () => {
  let guard: FeatureAbilityGuard;

  beforeEach(() => {
    guard = new FeatureAbilityGuard(null as any, null as any, null as any, null as any, null as any);
  });

  const withResource = (resource: any) => (guard as any).getResource({ tj_app: resource });

  describe('getResource', () => {
    it('resolves a FRONT_END app to APP + GLOBAL_DATA_SOURCE', () => {
      expect(withResource({ type: APP_TYPES.FRONT_END })).toEqual([
        { resourceType: MODULES.APP },
        { resourceType: MODULES.GLOBAL_DATA_SOURCE },
      ]);
    });

    it('resolves a MODULE app to MODULES + GLOBAL_DATA_SOURCE + APP (the bucket of an embedding app)', () => {
      expect(withResource({ type: APP_TYPES.MODULE })).toEqual([
        { resourceType: MODULES.MODULES },
        { resourceType: MODULES.GLOBAL_DATA_SOURCE },
        { resourceType: MODULES.APP },
      ]);
    });

    it('resolves a WORKFLOW app to WORKFLOWS + GLOBAL_DATA_SOURCE', () => {
      expect(withResource({ type: APP_TYPES.WORKFLOW })).toEqual([
        { resourceType: MODULES.WORKFLOWS },
        { resourceType: MODULES.GLOBAL_DATA_SOURCE },
      ]);
    });

    it('defaults an unrecognized app type to APP + GLOBAL_DATA_SOURCE', () => {
      expect(withResource({ type: 'something-else' })).toEqual([
        { resourceType: MODULES.APP },
        { resourceType: MODULES.GLOBAL_DATA_SOURCE },
      ]);
    });
  });

  it('getSubjectType returns App', () => {
    expect((guard as any).getSubjectType()).toBe(App);
  });

  it('forwardAbility is true', () => {
    expect((guard as any).forwardAbility()).toBe(true);
  });

  it('keeps each request on its own app when two requests overlap', async () => {
    let releaseFirst: () => void;
    const firstHeld = new Promise<void>((resolve) => (releaseFirst = resolve));
    const createAbility = jest.fn(async () => ({ can: () => true }));
    const findBan = jest.fn(async ({ where }) => {
      if (where.organizationId === 'org-module') await firstHeld;
      return null;
    });
    const shared = new FeatureAbilityGuard(
      { get: (key: string) => (key === 'tjModuleId' ? MODULES.DATA_QUERY : [FEATURE_KEY.RUN_EDITOR]) } as any,
      { resolve: async () => ({ createAbility }) } as any,
      { getLicenseTerms: async () => true } as any,
      { log: jest.fn() } as any,
      { getRepository: () => ({ findOne: findBan }) } as any
    );
    const contextFor = (type: string, organizationId: string) => {
      const request = { headers: {}, user: { id: type }, tj_app: { type, organizationId } };
      return {
        switchToHttp: () => ({ getRequest: () => request }),
        getClass: () => null,
        getHandler: () => null,
      } as any;
    };

    const moduleRun = shared.canActivate(contextFor(APP_TYPES.MODULE, 'org-module'));
    await shared.canActivate(contextFor(APP_TYPES.FRONT_END, 'org-app'));
    releaseFirst();
    await moduleRun;

    expect((createAbility.mock.calls as any[])[1][2][0]).toEqual({ resourceType: MODULES.MODULES });
  });
});
