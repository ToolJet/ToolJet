import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { QueryAuthGuard } from '@modules/data-queries/guards/query-auth.guard';
import { APP_TYPES } from '@modules/apps/constants';
import { WORKSPACE_STATUS } from '@modules/users/constants/lifecycle';

/**
 * Regression: POST /api/data-queries/:id/run (the viewer route) is confined to a front-end app's RELEASED
 * version for every caller. Anonymous callers get 401, a signed-in same-workspace user 403 (ticket #13209). Pure unit test; repositories and the passport JWT path are mocked.
 *
 * @group security
 */
describe('QueryAuthGuard — public app released-version boundary', () => {
  const ORG_ID = 'org-1';
  const APP_ID = 'app-1';
  const RELEASED_VERSION_ID = 'version-released';
  const QUERY_ID = 'query-1';

  let guard: QueryAuthGuard;
  let appRepository: { findByDataQuery: jest.Mock };
  let organizationRepository: { getSingleOrganizationWithId: jest.Mock; touchLastAccessedAt: jest.Mock };
  let dataQueryRepository: { isQueryInVersion: jest.Mock; findPublicParentAppForModuleQuery: jest.Mock };
  let transactionLogger: { log: jest.Mock };
  // super.canActivate() is passport's JWT guard; spied to simulate anonymous (rejects) vs authed (resolves).
  let jwtCanActivate: jest.SpyInstance;

  const contextFor = (user?: unknown, params: Record<string, string> = { id: QUERY_ID }): ExecutionContext =>
    ({
      switchToHttp: () => ({ getRequest: () => ({ params, user }) }),
    }) as unknown as ExecutionContext;

  const publicApp = (overrides: Record<string, unknown> = {}) => ({
    id: APP_ID,
    organizationId: ORG_ID,
    isPublic: true,
    type: APP_TYPES.FRONT_END,
    currentVersionId: RELEASED_VERSION_ID,
    ...overrides,
  });

  beforeEach(() => {
    appRepository = { findByDataQuery: jest.fn() };
    organizationRepository = {
      getSingleOrganizationWithId: jest.fn().mockResolvedValue({ status: WORKSPACE_STATUS.ACTIVE }),
      touchLastAccessedAt: jest.fn(),
    };
    dataQueryRepository = { isQueryInVersion: jest.fn(), findPublicParentAppForModuleQuery: jest.fn() };
    transactionLogger = { log: jest.fn() };
    guard = new QueryAuthGuard(
      organizationRepository as any,
      appRepository as any,
      dataQueryRepository as any,
      transactionLogger as any
    );
    jwtCanActivate = jest
      .spyOn(Object.getPrototypeOf(QueryAuthGuard.prototype), 'canActivate')
      .mockRejectedValue(new UnauthorizedException());
  });

  afterEach(() => jest.restoreAllMocks());

  it('allows an anonymous run of a query that belongs to the released version', async () => {
    appRepository.findByDataQuery.mockResolvedValue(publicApp());
    dataQueryRepository.isQueryInVersion.mockResolvedValue(true);

    await expect(guard.canActivate(contextFor(/* anonymous */))).resolves.toBe(true);
    expect(dataQueryRepository.isQueryInVersion).toHaveBeenCalledWith(QUERY_ID, RELEASED_VERSION_ID);
    expect(organizationRepository.touchLastAccessedAt).toHaveBeenCalledWith(ORG_ID);
    expect(jwtCanActivate).not.toHaveBeenCalled();
  });

  it('rejects an anonymous run of a DRAFT query on a public app that has a different released version', async () => {
    appRepository.findByDataQuery.mockResolvedValue(publicApp());
    dataQueryRepository.isQueryInVersion.mockResolvedValue(false); // query not in current_version_id

    await expect(guard.canActivate(contextFor(/* anonymous */))).rejects.toMatchObject({
      response: { message: expect.stringContaining('App is not released yet') },
    });
    expect(organizationRepository.touchLastAccessedAt).not.toHaveBeenCalled();
  });

  it('rejects an anonymous run when the public app has no released version at all', async () => {
    appRepository.findByDataQuery.mockResolvedValue(publicApp({ currentVersionId: null }));

    await expect(guard.canActivate(contextFor(/* anonymous */))).rejects.toBeInstanceOf(UnauthorizedException);
    // Short-circuits on the null pointer; never needs the per-query lookup.
    expect(dataQueryRepository.isQueryInVersion).not.toHaveBeenCalled();
  });

  describe('signed-in callers on the viewer route', () => {
    const endUser = { id: 'end-user', organizationId: ORG_ID };
    const forbidden = { response: { message: expect.stringContaining('Only the released version') } };

    beforeEach(() => jwtCanActivate.mockResolvedValue(true)); // a valid session

    it('A3: allows a signed-in end user to run a released public query', async () => {
      appRepository.findByDataQuery.mockResolvedValue(publicApp());
      dataQueryRepository.isQueryInVersion.mockResolvedValue(true);

      await expect(guard.canActivate(contextFor(endUser))).resolves.toBe(true);
    });

    it('A4: rejects a draft query of a public app with 403 for a same-workspace end user', async () => {
      appRepository.findByDataQuery.mockResolvedValue(publicApp());
      dataQueryRepository.isQueryInVersion.mockResolvedValue(false);

      const run = guard.canActivate(contextFor(endUser));
      await expect(run).rejects.toBeInstanceOf(ForbiddenException);
      await expect(run).rejects.toMatchObject(forbidden);
    });

    it('A6: rejects a signed-in run when the public app has no release (a withdrawn release included)', async () => {
      appRepository.findByDataQuery.mockResolvedValue(publicApp({ currentVersionId: null }));

      await expect(guard.canActivate(contextFor(endUser))).rejects.toBeInstanceOf(ForbiddenException);
      expect(dataQueryRepository.isQueryInVersion).not.toHaveBeenCalled();
    });

    it('A6: rejects an older release once a newer one is current (the lookup follows currentVersionId)', async () => {
      appRepository.findByDataQuery.mockResolvedValue(publicApp({ currentVersionId: 'version-2' }));
      dataQueryRepository.isQueryInVersion.mockImplementation(
        async (_queryId: string, versionId: string) => versionId === 'version-1'
      );

      await expect(guard.canActivate(contextFor(endUser))).rejects.toBeInstanceOf(ForbiddenException);
      expect(dataQueryRepository.isQueryInVersion).toHaveBeenCalledWith(QUERY_ID, 'version-2');
    });

    it('A7: rejects a draft for a builder too: drafts run through the builder routes, never the viewer', async () => {
      appRepository.findByDataQuery.mockResolvedValue(publicApp({ currentVersionId: null }));

      await expect(guard.canActivate(contextFor({ id: 'builder', organizationId: ORG_ID }))).rejects.toBeInstanceOf(
        ForbiddenException
      );
    });

    it('rejects a draft query of a PRIVATE app with 403, whatever the caller can view', async () => {
      appRepository.findByDataQuery.mockResolvedValue(publicApp({ isPublic: false }));
      dataQueryRepository.isQueryInVersion.mockResolvedValue(false);

      await expect(guard.canActivate(contextFor(endUser))).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('A10: keeps the workspace rejection for a user from another workspace (401, not 403)', async () => {
      appRepository.findByDataQuery.mockResolvedValue(publicApp());
      dataQueryRepository.isQueryInVersion.mockResolvedValue(false);

      await expect(guard.canActivate(contextFor({ id: 'outsider', organizationId: 'org-2' }))).rejects.toBeInstanceOf(
        UnauthorizedException
      );
    });

    it('does not apply the front-end release rule to workflows', async () => {
      appRepository.findByDataQuery.mockResolvedValue(publicApp({ type: APP_TYPES.WORKFLOW, currentVersionId: null }));

      await expect(guard.canActivate(contextFor(endUser))).resolves.toBe(true);
      expect(dataQueryRepository.isQueryInVersion).not.toHaveBeenCalled();
    });
  });

  it('A2: anonymous callers get 401 for a never-released private app too', async () => {
    appRepository.findByDataQuery.mockResolvedValue(publicApp({ isPublic: false, currentVersionId: null }));

    await expect(guard.canActivate(contextFor(/* anonymous */))).rejects.toMatchObject({
      response: { message: expect.stringContaining('Authentication is required') },
    });
  });
});
