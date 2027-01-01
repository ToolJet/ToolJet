import { HttpException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import * as requestIp from 'request-ip';
import { App } from '@entities/app.entity';
import { User } from '@entities/user.entity';
import { AppsService } from '@modules/apps/service';
import { AppsRepository } from '@modules/apps/repository';
import { AUDIT_LOGS_REQUEST_CONTEXT_KEY } from '@modules/app/constants';
import { MODULES } from '@modules/app/constants/modules';
import { RequestContext } from '@modules/request-context/service';
import { APP_TYPES, FEATURE_KEY } from '@modules/apps/constants';
import { UserPermissions } from '@modules/ability/types';
import { GitDetailsResolver } from '@modules/git-sync-configs/guards/git-sync-edit-guard';
import { deletable } from './actions';
import { DashboardService } from './dashboard.service';
import { BulkDeleteAppsDto, BulkResultResponseDto, bulkResult } from './dto/bulk.dto';

// Not @Injectable: provided by a factory in apps/module.ts (edition-resolved AppsService / AppsRepository).
export class BulkDeleteService {
  constructor(
    private readonly dashboardService: DashboardService,
    private readonly appsService: AppsService,
    private readonly appsRepository: AppsRepository,
    private readonly eventEmitter: EventEmitter2
  ) {}

  async delete(user: User, dto: BulkDeleteAppsDto): Promise<BulkResultResponseDto> {
    await this.dashboardService.assertBranchInWorkspace(user, dto.branch_id);
    const permissions = await this.dashboardService.permissions(user, dto.type);
    const allowed: App[] = [];
    const blockedIds: string[] = [];
    const apps = await this.appsRepository.findForBulkDelete(dto.app_ids, user.organizationId, dto.branch_id);
    const gitRules = this.gitRules(user);
    for (const id of dto.app_ids) {
      const app = apps.get(id.toLowerCase());
      // Already gone, so a repeated request succeeds. Another workspace's id gets the same answer.
      if (!app) continue;
      if (await this.canDelete(user, permissions, dto.type, app, gitRules, dto.branch_id)) allowed.push(app);
      else blockedIds.push(id);
    }
    if (blockedIds.length) return bulkResult(blockedIds);
    const refused: string[] = [];
    for (const app of allowed) {
      if (!(await this.deleteOne(app, user, gitRules, dto.branch_id))) refused.push(app.id);
    }
    return bulkResult(refused);
  }

  // Create once per request and pass it to every canDelete and deleteOne call.
  gitRules(user: User): GitDetailsResolver {
    return this.appsService.gitDeleteRules(user.organizationId);
  }

  // The per-app check bulk app delete applies; the folder bulk delete reuses it for folder_and_apps.
  async canDelete(
    user: User,
    permissions: UserPermissions,
    type: APP_TYPES,
    app: App,
    gitRules: GitDetailsResolver,
    branchId?: string
  ): Promise<boolean> {
    const permitted =
      app.type === type &&
      deletable(permissions, type, user.id, {
        id: app.id,
        ownerId: app.userId,
        folderId: null,
        currentVersionId: app.currentVersionId,
        isMaintenanceOn: !!app.isMaintenanceOn,
      });
    return permitted && (await this.passesServiceChecks(app, user, gitRules, branchId));
  }

  // Deletes one checked app (AppsService.delete + its audit entry); false on an HttpException refusal.
  async deleteOne(app: App, user: User, gitRules: GitDetailsResolver, branchId?: string): Promise<boolean> {
    try {
      await this.appsService.delete(app, user, branchId, gitRules);
      this.emitDeleteAuditLogEntry();
      return true;
    } catch (error) {
      if (!(error instanceof HttpException)) throw error;
      return false;
    }
  }

  // appsService.delete sets one audit-log local per call, meant to be read once by the response
  // interceptor at the end of the request. That model can't produce one entry per app in a loop,
  // so emit and consume it here instead, then clear it so the interceptor doesn't re-emit the last one.
  private emitDeleteAuditLogEntry(): void {
    const context = RequestContext.currentContext;
    const logsData = context?.res?.locals?.[AUDIT_LOGS_REQUEST_CONTEXT_KEY];
    if (!logsData?.userId) return;

    this.eventEmitter.emit('auditLogEntry', {
      ...logsData,
      ipAddress: requestIp.getClientIp(context.req),
      userAgent: context.req?.headers['user-agent'],
      resourceType: MODULES.APP,
      actionType: FEATURE_KEY.DELETE,
    });

    delete context.res.locals[AUDIT_LOGS_REQUEST_CONTEXT_KEY];
  }

  private async passesServiceChecks(
    app: App,
    user: User,
    gitRules: GitDetailsResolver,
    branchId?: string
  ): Promise<boolean> {
    try {
      await this.appsService.assertDeletable(app, user, branchId, gitRules);
      return true;
    } catch (error) {
      if (error instanceof HttpException) return false;
      throw error;
    }
  }
}
