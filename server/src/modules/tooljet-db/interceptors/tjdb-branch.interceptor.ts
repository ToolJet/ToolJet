import {
  applyDecorators,
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  SetMetadata,
  UseInterceptors,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';
import { DEFAULT_BRANCH, RequestContext, TjdbBranch } from '@modules/request-context/service';

export const TJDB_BRANCH_SCOPE = 'tjdbBranchScope';

// next.handle() must be called inside the scope: Nest binds the async context at that call, not at subscribe.

@Injectable()
export class TjdbDefaultBranchInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return RequestContext.runWithTjdbBranch(DEFAULT_BRANCH, () => next.handle());
  }
}

@Injectable()
export class TjdbRequestBranchInterceptor implements NestInterceptor {
  constructor(protected readonly gitSyncConfigsUtilService: GitSyncConfigsUtilService) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const { user } = context.switchToHttp().getRequest<{
      user?: { organizationId?: string; branchId?: string | null };
    }>();
    const branch = await this.requestBranch(user?.organizationId, user?.branchId);
    return RequestContext.runWithTjdbBranch(branch, () => next.handle());
  }

  // With multi-branch off, a stale last-active branch on the user must not hide every table.
  private async requestBranch(organizationId?: string, branchId?: string | null): Promise<TjdbBranch> {
    if (!organizationId || !branchId) return DEFAULT_BRANCH;
    const { isMultiBranchingEnabled } = await this.gitSyncConfigsUtilService.getDetails(organizationId);
    return isMultiBranchingEnabled ? branchId : DEFAULT_BRANCH;
  }
}

/** 'request' follows the caller's active branch; 'default' always works on the default branch. */
export function TjdbBranchScope(scope: 'request' | 'default'): ClassDecorator & MethodDecorator {
  return applyDecorators(
    SetMetadata(TJDB_BRANCH_SCOPE, scope),
    UseInterceptors(scope === 'request' ? TjdbRequestBranchInterceptor : TjdbDefaultBranchInterceptor)
  );
}
