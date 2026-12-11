import { FeatureAbilityGuard } from '@modules/apps/ability/guard';
import { FEATURE_KEY } from '@modules/apps/constants';
import { MODULES } from '@modules/app/constants/modules';
import { makeExecutionContext } from 'test-helper';

// FeatureAbilityGuard is a singleton: it reads the app back from an instance field after
// awaiting the ban-list lookup. A request that interleaves in that window must not change
// which resource type the first request builds its permissions for.
describe('FeatureAbilityGuard concurrent requests', () => {
  const deferred = <T>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((r) => (resolve = r));
    return { promise, resolve };
  };

  it('builds the ability for the app resource type even when an app-less request interleaves', async () => {
    const banListLookup = deferred<null>();
    const banListRepo = { findOne: jest.fn().mockReturnValueOnce(banListLookup.promise).mockResolvedValue(null) };
    const dataSource = { getRepository: jest.fn().mockReturnValue(banListRepo) };
    const createAbility = jest.fn().mockResolvedValue({ can: () => true });
    const reflector = {
      get: jest.fn((key: string) => (key === 'tjModuleId' ? MODULES.APP : [FEATURE_KEY.GET_ONE])),
    };
    const guard = new FeatureAbilityGuard(
      reflector as any,
      { resolve: jest.fn().mockResolvedValue({ createAbility }) } as any,
      {
        getLicenseTermsInstance: jest.fn().mockResolvedValue(true),
        getLicenseTerms: jest.fn().mockResolvedValue(true),
      } as any,
      { log: jest.fn() } as any,
      dataSource as any
    );

    const app = { id: 'app-1', type: 'front-end', isPublic: false, organizationId: 'org-1' };
    const user = { id: 'user-1', organizationId: 'org-1' };

    // Request A reaches the ban-list lookup and waits there
    const requestA = guard.canActivate(
      makeExecutionContext({ request: { headers: {}, user, tj_app: app, tj_resource_id: app.id } })
    );
    // Request B carries no app and runs to completion in between
    await guard.canActivate(makeExecutionContext({ request: { headers: {}, user } }));
    banListLookup.resolve(null);
    await requestA;

    const [, , resources] = createAbility.mock.calls.find(([, , , request]) => request.tj_app)!;
    expect(resources).toEqual([{ resourceType: MODULES.APP }]);
  });
});
