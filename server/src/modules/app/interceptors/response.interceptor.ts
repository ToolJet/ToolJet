import { Injectable, NestInterceptor } from '@nestjs/common';
import { CallHandler, ExecutionContext } from '@nestjs/common/interfaces';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { MODULES } from '@modules/app/constants/modules';
import { AuditLogFields } from '@modules/audit-logs/types';
import { Reflector } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { MODULE_INFO } from '@modules/app/constants/module-info';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { FeatureConfig } from '../types';
import { AUDIT_LOGS_QUEUED_ENTRIES_KEY, AUDIT_LOGS_REQUEST_CONTEXT_KEY } from '../constants';
import { cloneDeep } from 'lodash';
import * as requestIp from 'request-ip';
import { applyExternalApiActor, RequestWithExternalApiActor } from '@modules/external-apis/helpers/audit-actor';

@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  constructor(
    private reflector: Reflector,
    private logger: Logger,
    private eventEmitter: EventEmitter2
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    return next.handle().pipe(
      tap(async (data) => {
        const response = context.switchToHttp().getResponse();
        const request = context.switchToHttp().getRequest();

        if (!response) {
          return;
        }

        const externalApiActor = (request as RequestWithExternalApiActor).tj_external_api_actor;
        const queuedEntries: AuditLogFields[] = response.locals?.[AUDIT_LOGS_QUEUED_ENTRIES_KEY] ?? [];
        if (queuedEntries.length && response.statusCode >= 200 && response.statusCode < 300) {
          queuedEntries.forEach((entry) =>
            this.eventEmitter.emit('auditLogEntry', applyExternalApiActor(entry, externalApiActor))
          );
        }

        const logsData: AuditLogFields = cloneDeep(response.locals?.[AUDIT_LOGS_REQUEST_CONTEXT_KEY]);

        const module = cloneDeep(this.reflector.get<MODULES>('tjModuleId', context.getClass()));
        let features = cloneDeep(this.reflector.get<string[]>('tjFeatureId', context.getHandler()));

        if (features && !Array.isArray(features)) {
          features = [features];
        }
        if (!features || features.length === 0) {
          return;
        }
        const featureInfo: FeatureConfig = MODULE_INFO?.[module]?.[features[0]];

        if (!featureInfo || featureInfo?.skipAuditLogs || !logsData || !logsData?.userId) {
          return;
        }

        const timeTaken = response.locals?.tj_start_time
          ? Date.now() - (response.locals?.tj_start_time || Date.now())
          : 'unknown';

        if (!logsData.metadata) {
          logsData.metadata = {};
        }
        if (request.user?.oauthGrantId) {
          logsData.metadata = {
            ...logsData.metadata,
            oauthGrantId: request.user.oauthGrantId,
            oauthClientId: request.user.oauthClientId,
          };
        }
        Object.assign(logsData, applyExternalApiActor(logsData, externalApiActor));
        if (response.locals?.tj_transactionId) {
          logsData.metadata = {
            ...logsData.metadata,
            transactionId: response.locals.tj_transactionId,
            totalDuration: timeTaken,
            route: response.locals.tj_route,
          };
        }

        // Check if the status code indicates success (2xx)
        const isSuccess = response.statusCode >= 200 && response.statusCode < 300;

        if (isSuccess || featureInfo.allowFailedAuditLogs) {
          try {
            const clientIp = (request as any)?.clientIp;

            this.eventEmitter.emit('auditLogEntry', {
              ...logsData,
              ipAddress: clientIp || (request && requestIp.getClientIp(request)),
              userAgent: request?.headers['user-agent'],
              resourceType: module,
              actionType: logsData?.actionType || featureInfo?.auditLogsKey || features[0],
            });
          } catch (error) {
            this.logger.error('Failed to create audit log:', error);
          }
        }
      })
    );
  }
}
