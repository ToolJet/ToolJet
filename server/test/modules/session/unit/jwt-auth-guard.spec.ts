/** @group security */
import { ExecutionContext, UnauthorizedException, UseGuards } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import * as passport from 'passport';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';

describe('JwtAuthGuard', () => {
  const validate = jest.fn();
  const contextFor = (request: object) =>
    ({ switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({}) }) }) as ExecutionContext;

  beforeAll(() => {
    class StubJwtStrategy extends passport.Strategy {
      name = 'jwt';
      async authenticate() {
        const user = await validate();
        if (user) this.success(user);
        else this.fail(401);
      }
    }
    passport.use(new StubJwtStrategy());
  });
  afterAll(() => passport.unuse('jwt'));
  beforeEach(() => validate.mockReset().mockImplementation(async () => ({ id: 'user-1' })));

  it('should authenticate once when a controller and its parent both declare the guard', async () => {
    @UseGuards(JwtAuthGuard)
    class Parent {}
    @UseGuards(JwtAuthGuard)
    class Child extends Parent {}
    const guards = Reflect.getMetadata(GUARDS_METADATA, Child);
    expect(guards).toHaveLength(2);

    const request: { user?: object } = {};
    for (const Guard of guards) await expect(new Guard().canActivate(contextFor(request))).resolves.toBe(true);

    expect(validate).toHaveBeenCalledTimes(1);
    expect(request.user).toEqual({ id: 'user-1' });
  });

  it('should authenticate every request', async () => {
    const guard = new JwtAuthGuard();

    await guard.canActivate(contextFor({}));
    await guard.canActivate(contextFor({}));

    expect(validate).toHaveBeenCalledTimes(2);
  });

  it('should authenticate again when something else set the user', async () => {
    const guard = new JwtAuthGuard();
    const request: { user?: object } = { user: { id: 'planted' } };

    await guard.canActivate(contextFor(request));
    expect(request.user).toEqual({ id: 'user-1' });
    request.user = { id: 'replaced' };
    await guard.canActivate(contextFor(request));

    expect(validate).toHaveBeenCalledTimes(2);
    expect(request.user).toEqual({ id: 'user-1' });
  });

  it('should not remember a rejected request', async () => {
    const guard = new JwtAuthGuard();
    const request = {};
    validate.mockResolvedValue(undefined);

    await expect(guard.canActivate(contextFor(request))).rejects.toThrow(UnauthorizedException);
    await expect(guard.canActivate(contextFor(request))).rejects.toThrow(UnauthorizedException);

    expect(validate).toHaveBeenCalledTimes(2);
  });
});
