/** @group platform */
import { ExecutionContext, NotFoundException } from '@nestjs/common';
import { ValidateQueryAppGuard } from '@modules/data-queries/guards/validate-query-app.guard';
import { AppVersionStatus } from '@entities/app_version.entity';

const app = { id: 'app-1', currentVersionId: 'v-released' };

const guardFor = (storedQuery: { id: string; appVersionId: string } | null) => {
  const versionRepository = {
    findAppFromVersion: jest.fn(async () => ({ ...app })),
    findById: jest.fn(async () => ({ id: 'v-released', status: AppVersionStatus.PUBLISHED })),
  };
  const appsRepository = {
    findByDataQuery: jest.fn(async (_id: string, _org: string, versionId: string) =>
      storedQuery?.appVersionId === versionId ? { ...app } : null
    ),
    findById: jest.fn(),
  };
  const dataQueryRepository = { getOneById: jest.fn(async () => storedQuery) };
  const guard = new ValidateQueryAppGuard(
    versionRepository as never,
    appsRepository as never,
    { log: jest.fn() } as never,
    dataQueryRepository as never
  );
  return { guard, versionRepository };
};

const contextFor = (params: Record<string, string>) => {
  const request: Record<string, unknown> = { params, body: {}, user: { id: 'u', organizationId: 'org' } };
  return { request, context: { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext };
};

describe('ValidateQueryAppGuard: query and version in the URL', () => {
  it('accepts a query of the version', async () => {
    const { guard } = guardFor({ id: 'q', appVersionId: 'v-released' });
    const { context, request } = contextFor({ id: 'q', versionId: 'v-released' });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.tj_version_is_saved).toBe(true);
  });

  it('answers 404 for a query that belongs to another version', async () => {
    const { guard, versionRepository } = guardFor({ id: 'q', appVersionId: 'v-other' });
    const { context } = contextFor({ id: 'q', versionId: 'v-released' });

    await expect(guard.canActivate(context)).rejects.toThrow(NotFoundException);
    expect(versionRepository.findAppFromVersion).not.toHaveBeenCalled();
  });

  // An AI-edit snapshot run may target a query that has since been deleted.
  it('resolves the app from the version when the query no longer exists', async () => {
    const { guard } = guardFor(null);
    const { context, request } = contextFor({ id: 'deleted', versionId: 'v-released' });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.tj_app).toMatchObject({ id: 'app-1' });
  });
});
