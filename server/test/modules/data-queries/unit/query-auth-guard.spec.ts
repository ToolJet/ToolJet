/**
 * QueryAuthGuard on the viewer run route (POST /data-queries/:id/run): what is specific to module queries.
 * A module has no viewer permissions of its own, so a signed-in user runs its queries only through a released
 * app embedding it (the guard hands those parents to the ability). Public-app release rules and the workspace
 * boundary are covered in query-auth-guard-released-version.spec.ts and query-auth-guard-workspace-boundary.spec.ts.
 */
import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { App } from '@entities/app.entity';
import { APP_TYPES } from '@modules/apps/constants';
import { QueryAuthGuard } from '@modules/data-queries/guards/query-auth.guard';

describe('QueryAuthGuard', () => {
  const jwtCanActivate = jest.spyOn(AuthGuard('jwt').prototype, 'canActivate');
  const findByDataQuery = jest.fn();
  const findPublicParentAppForModuleQuery = jest.fn();
  const findParentAppsForModuleQuery = jest.fn();

  const guard = new QueryAuthGuard(
    {
      getSingleOrganizationWithId: jest.fn().mockResolvedValue(null),
      touchLastAccessedAt: jest.fn(),
    } as unknown as ConstructorParameters<typeof QueryAuthGuard>[0],
    { findByDataQuery } as unknown as ConstructorParameters<typeof QueryAuthGuard>[1],
    {
      findPublicParentAppForModuleQuery,
      findParentAppsForModuleQuery,
    } as unknown as ConstructorParameters<typeof QueryAuthGuard>[2],
    { log: jest.fn() } as unknown as ConstructorParameters<typeof QueryAuthGuard>[3]
  );

  const contextFor = (queryId: string, request: Record<string, unknown> = {}) =>
    ({
      switchToHttp: () => ({ getRequest: () => Object.assign(request, { params: { id: queryId } }) }),
    }) as unknown as ExecutionContext;

  const publicApp = (overrides: Partial<App> = {}) =>
    ({
      id: 'app1',
      organizationId: 'org1',
      type: APP_TYPES.FRONT_END,
      isPublic: true,
      currentVersionId: 'released-version',
      ...overrides,
    }) as App;

  beforeEach(() => {
    jest.clearAllMocks();
    // No session: the JWT strategy rejects the request.
    jwtCanActivate.mockRejectedValue(new UnauthorizedException());
  });

  afterAll(() => jwtCanActivate.mockRestore());

  describe('POST /data-queries/:id/run | public workflow', () => {
    it('should keep allowing unauthenticated runs without a released-version check', async () => {
      findByDataQuery.mockResolvedValue(publicApp({ type: APP_TYPES.WORKFLOW, currentVersionId: null }));

      await expect(guard.canActivate(contextFor('workflow-query'))).resolves.toBe(true);
    });
  });

  describe('POST /data-queries/:id/run | module query', () => {
    const moduleApp = () => publicApp({ id: 'module1', type: APP_TYPES.MODULE, isPublic: false });
    const parents = [
      { id: 'parent1', isPublic: false },
      { id: 'parent2', isPublic: true },
    ];

    it('should hand a signed-in user the released parent apps embedding the module to the ability', async () => {
      findByDataQuery.mockResolvedValue(moduleApp());
      findParentAppsForModuleQuery.mockResolvedValue(parents);
      jwtCanActivate.mockResolvedValue(true);
      const request: Record<string, unknown> = { user: { organizationId: 'org1' } };

      await expect(guard.canActivate(contextFor('module-query', request))).resolves.toBe(true);
      expect(findParentAppsForModuleQuery).toHaveBeenCalledWith('module1', 'module-query');
      expect(request.tj_module_parent_apps).toEqual(parents);
      // Parent resolution feeds the ability; it must not mark the module itself public.
      expect((request.tj_app as App).isPublic).toBe(false);
    });

    it('should refuse a signed-in user of another workspace before looking up parent apps', async () => {
      findByDataQuery.mockResolvedValue(moduleApp());
      jwtCanActivate.mockResolvedValue(true);

      await expect(
        guard.canActivate(contextFor('module-query', { user: { organizationId: 'other-org' } }))
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(findParentAppsForModuleQuery).not.toHaveBeenCalled();
    });

    it('should let an anonymous run through only when a public parent app embeds the module', async () => {
      findByDataQuery.mockResolvedValue(moduleApp());
      findPublicParentAppForModuleQuery.mockResolvedValue({ id: 'parent2' });

      await expect(guard.canActivate(contextFor('module-query'))).resolves.toBe(true);
      expect(findParentAppsForModuleQuery).not.toHaveBeenCalled();
    });

    it('should require authentication when no public parent app embeds the module', async () => {
      findByDataQuery.mockResolvedValue(moduleApp());
      findPublicParentAppForModuleQuery.mockResolvedValue(null);

      await expect(guard.canActivate(contextFor('module-query'))).rejects.toBeInstanceOf(UnauthorizedException);
    });
  });
});
