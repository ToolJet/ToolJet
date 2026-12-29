import { ExecutionContext, Injectable, NotFoundException } from '@nestjs/common';
import { ValidAppGuard } from '@modules/apps/guards/valid-app.guard';
import { APP_TYPES } from '@modules/apps/constants';

/** ValidAppGuard, and comments live on front-end apps only: modules and workflows have no canvas to pin to. */
@Injectable()
export class ValidCommentAppGuard extends ValidAppGuard {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    await super.canActivate(context);
    const { type } = context.switchToHttp().getRequest().tj_app;
    if (type !== APP_TYPES.FRONT_END)
      throw new NotFoundException('App not found. Comments are not available on this app type');
    return true;
  }
}
