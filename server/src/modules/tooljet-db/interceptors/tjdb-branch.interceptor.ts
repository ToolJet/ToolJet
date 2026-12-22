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
import { EntityManager } from 'typeorm';
import { isUUID } from 'class-validator';
import { DataQuery } from '@entities/data_query.entity';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';
import { DEFAULT_BRANCH, RequestContext, TjdbBranch } from '@modules/request-context/service';

export const TJDB_BRANCH_SCOPE = 'tjdbBranchScope';

/**
 * The scope for a branch the caller chose (their active branch, or one named in a request body). With multi-branch
 * off, a stale one must neither hide the default branch's tables nor receive new ones.
 */
export async function tjdbCallerBranch(
  gitSyncConfigsUtilService: GitSyncConfigsUtilService,
  organizationId?: string,
  branchId?: string | null
): Promise<TjdbBranch> {
  if (!organizationId || !branchId) return DEFAULT_BRANCH;
  const { isMultiBranchingEnabled } = await gitSyncConfigsUtilService.getDetails(organizationId);
  return isMultiBranchingEnabled ? branchId : DEFAULT_BRANCH;
}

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
    const branch = await tjdbCallerBranch(this.gitSyncConfigsUtilService, user?.organizationId, user?.branchId);
    return RequestContext.runWithTjdbBranch(branch, () => next.handle());
  }
}

/**
 * The proxy run for a saved query (`data-query-id`) reads that query's branch, not the caller's: a released or
 * public app has no caller branch, and an editor can be on another one.
 */
@Injectable()
export class TjdbDataQueryBranchInterceptor implements NestInterceptor {
  constructor(protected readonly manager: EntityManager) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const { headers } = context.switchToHttp().getRequest<{ headers: Record<string, string | undefined> }>();
    const dataQueryId = headers['data-query-id'];
    const query =
      isUUID(dataQueryId) &&
      (await this.manager.findOne(DataQuery, { where: { id: dataQueryId }, relations: ['appVersion'] }));
    if (!query) return next.handle();
    return RequestContext.runWithTjdbBranch(query.appVersion?.branchId || DEFAULT_BRANCH, () => next.handle());
  }
}

/** 'request' follows the caller's active branch; 'default' always works on the default branch. */
export function TjdbBranchScope(scope: 'request' | 'default'): ClassDecorator & MethodDecorator {
  return applyDecorators(
    SetMetadata(TJDB_BRANCH_SCOPE, scope),
    UseInterceptors(scope === 'request' ? TjdbRequestBranchInterceptor : TjdbDefaultBranchInterceptor)
  );
}
