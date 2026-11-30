import { ExecutionContext } from '@nestjs/common';
import { PublicAppViewerGuard, PublicAppViewerRequest } from '@modules/apps/guards/public-app-viewer.guard';
import { User } from '@entities/user.entity';
import { FeatureAbilityFactory } from '@modules/apps/ability';
import { makeExecutionContext } from 'test-helper';

const APP_WORKSPACE = 'workspace-a';
const OTHER_WORKSPACE = 'workspace-b';

type ViewerRequest = PublicAppViewerRequest & { tj_app: { isPublic: boolean; organizationId: string } };

/** The JWT strategy accepts a signed-in user for the workspace named in the tj-workspace-id header. */
const jwtAcceptsUserFor = (headerWorkspace: string) =>
  jest.spyOn(Object.getPrototypeOf(PublicAppViewerGuard.prototype), 'canActivate').mockImplementation(async function (
    context: ExecutionContext
  ) {
    const request = context.switchToHttp().getRequest<ViewerRequest>();
    request.user = { id: 'user-1', organizationId: headerWorkspace } as User;
    return true;
  });

const openPublicApp = async ({ canOpenApp = true } = {}) => {
  const abilityFactory = {
    createAbility: jest.fn().mockResolvedValue({ can: () => canOpenApp }),
  } as unknown as FeatureAbilityFactory;
  const request: ViewerRequest = { tj_app: { isPublic: true, organizationId: APP_WORKSPACE } };
  const allowed = await new PublicAppViewerGuard(abilityFactory).canActivate(makeExecutionContext({ request }));
  return { allowed, request };
};

/** @group platform */
describe('PublicAppViewerGuard', () => {
  afterEach(() => jest.restoreAllMocks());

  it('leaves a signed-in user from another workspace anonymous on a public app', async () => {
    jwtAcceptsUserFor(OTHER_WORKSPACE);

    const { allowed, request } = await openPublicApp();

    expect(allowed).toBe(true);
    expect(request.tj_public_app_viewer).toBeUndefined();
    expect(request.user).toBeUndefined();
  });

  it('records a signed-in member of the app workspace as the public app viewer', async () => {
    jwtAcceptsUserFor(APP_WORKSPACE);

    const { allowed, request } = await openPublicApp();

    expect(allowed).toBe(true);
    expect(request.tj_public_app_viewer).toMatchObject({ id: 'user-1', organizationId: APP_WORKSPACE });
    expect(request.user).toBeUndefined();
  });

  it('treats a signed-in member with no access to the app as a public user', async () => {
    jwtAcceptsUserFor(APP_WORKSPACE);

    const { allowed, request } = await openPublicApp({ canOpenApp: false });

    expect(allowed).toBe(true);
    expect(request.tj_public_app_viewer).toBeUndefined();
    expect(request.user).toBeUndefined();
  });
});
