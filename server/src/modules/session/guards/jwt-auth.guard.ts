import { ExecutionContext, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

// The user this guard put on each request. Holds the user, not a flag, so a request whose user was
// replaced since then is authenticated again.
const authenticatedUsers = new WeakMap<object, unknown>();

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  // A controller runs its parent's guards as well as its own, so both declaring this guard runs it twice.
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    if (request.user && authenticatedUsers.get(request) === request.user) return true;

    await super.canActivate(context);
    authenticatedUsers.set(request, request.user);
    return true;
  }
}
