import {
  BadRequestException,
  BeforeApplicationShutdown,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import * as requestIp from 'request-ip';
import { isStreamingService } from '@tooljet/plugins/dist/packages/common/lib';
import type { StreamMessage, SubscribeContext } from '@tooljet/plugins/dist/packages/common/lib';
import { App } from '@entities/app.entity';
import { User } from '@entities/user.entity';
import { DataSource } from '@entities/data_source.entity';
import { AppAbility } from '@modules/casl/casl-ability.factory';
import { DataQueriesUtilService } from '../util.service';
import { DataQueriesService } from '../service';
import { DataQueryRepository } from '../repository';
import { DataQueryStatus } from '../services/status.service';
import { AUDIT_LOGS_REQUEST_CONTEXT_KEY } from '@modules/app/constants';
import { StreamDataQueryDto } from '../dto';
import { QueryStreamLimits } from './limits';
import { StreamAdmission } from './admission';
import { SsePump } from './sse-pump';

export interface StreamQueryParams {
  user?: User;
  app: App;
  dataQueryId: string;
  body: StreamDataQueryDto;
  environmentId?: string;
  mode?: string;
  /** Present only on the editor route: the authoring convenience may save the posted options. */
  editor?: { ability: AppAbility; dataSource: DataSource; appAbility?: AppAbility };
  req: Request;
  res: Response;
}

// The plugin interface types dataSourceUpdatedAt as string, but run() has always received the Date from
// data_source_options (plugins only use it in connection-cache keys); subscribe() gets the same value.
type StreamingPlugin = {
  subscribe(
    sourceOptions: object,
    queryOptions: object,
    dataSourceId: string,
    dataSourceUpdatedAt: Date | string,
    context: SubscribeContext
  ): Promise<void>;
};

type ResolvedExecution = Awaited<ReturnType<DataQueriesUtilService['resolveQueryExecution']>>;

/** A failure the plugin may tag with `data: { code, retryable }` and explain in `description` (QueryError carries both). */
type StreamFailure =
  | { message?: string; description?: unknown; data?: { code?: unknown; retryable?: unknown } }
  | undefined;

// runQuery's refusal text (util.service.ts), kept identical.
const PUBLIC_MULTI_AUTH_MESSAGE = 'Authentication required for all users should be turned off since the app is public';

/** The open frame's buffer size: the query's own `buffer_size` when valid, never above the server cap. */
function effectiveBufferSize(requested: unknown, cap: number): number {
  const n = Number(requested);
  return Math.min(Number.isFinite(n) && n > 0 ? n : cap, cap);
}

/**
 * The audit-log locals runQuery sets (util.service.ts), same fields: ResponseInterceptor turns them into one
 * DATA_QUERY_RUN entry when the handler completes, which for a stream is when it closes.
 */
function streamAuditData(
  user: User,
  dataQuery: { id?: string; name?: string } | undefined,
  app: App,
  resolved: ResolvedExecution,
  queryStatus: DataQueryStatus
) {
  const { dataSource, effectiveAppName } = resolved;
  return {
    userId: user.id,
    organizationId: user.organizationId,
    resourceId: dataQuery?.id,
    resourceName: dataQuery?.name,
    metadata: {
      ...queryStatus.getMetaData(),
      appId: app?.id || 'unknown',
      appName: effectiveAppName || 'unknown',
      dataSourceType: dataSource?.kind || 'unknown',
    },
    resourceData: { dataSourceId: dataSource?.id, dataSourceName: dataSource?.name },
  };
}

/**
 * Streaming queries: one plugin subscription per open HTTP response, on this pod. No shared state: limits are
 * counted per pod (StreamAdmission) and a disconnect, limit, max duration or shutdown aborts the subscription.
 *
 * Not @Injectable on purpose: module.ts builds it with a factory so it receives the edition-resolved
 * DataQueriesService / DataQueriesUtilService classes (EE registers subclasses under their own tokens).
 */
export class QueryStreamService implements BeforeApplicationShutdown {
  private readonly logger = new Logger('QueryStreamService');
  private readonly admission: StreamAdmission;
  private readonly active = new Set<{ pump: SsePump; controller: AbortController }>();

  constructor(
    private readonly limits: QueryStreamLimits,
    private readonly util: DataQueriesUtilService,
    private readonly dataQueriesService: DataQueriesService,
    private readonly dataQueryRepository: DataQueryRepository
  ) {
    this.admission = new StreamAdmission(limits);
  }

  get openCount(): number {
    return this.active.size;
  }

  async stream(params: StreamQueryParams): Promise<void> {
    const { user, app, dataQueryId, body, environmentId, mode, editor, req, res } = params;
    if (!this.limits.enabled) throw new ForbiddenException('Streaming queries are turned off on this server');

    const dataQuery = await this.dataQueryRepository.getOneById(dataQueryId, { dataSource: true, appVersion: true });
    if (editor) {
      await this.dataQueriesService.applyAuthoredRunOptions(
        user,
        dataQuery,
        body.options,
        editor.ability,
        editor.dataSource,
        res,
        mode,
        app,
        editor.appAbility
      );
    }

    try {
      await this.util.assertQueryAccess(user, dataQuery, app, mode);
    } catch (error) {
      // Never 401: the frontend treats any 401 as an expired session. A 403 refusal keeps its reason.
      const refusal = (error as { data?: { responseObject?: { statusCode?: number; responseBody?: unknown } } })?.data
        ?.responseObject;
      const reason = refusal?.statusCode === 403 && typeof refusal.responseBody === 'string' && refusal.responseBody;
      throw new ForbiddenException(reason || 'You do not have access to this query');
    }

    let resolved: ResolvedExecution;
    try {
      resolved = await this.util.resolveQueryExecution(user, dataQuery, body.resolvedOptions ?? {}, environmentId, app);
    } catch (error) {
      if (error instanceof HttpException) {
        if (error.getStatus() === HttpStatus.UNAUTHORIZED) throw new ForbiddenException(error.message);
        throw error;
      }
      throw new BadRequestException((error as Error)?.message || 'Query could not be prepared');
    }
    const { service, sourceOptions, parsedQueryOptions, dataSource, dataSourceOptions, effectiveIsPublic } = resolved;
    if (!isStreamingService(service)) throw new BadRequestException('This query does not stream');
    const plugin = service as unknown as StreamingPlugin;
    // Same refusal as runQuery: multi-auth will not work with public apps.
    if (effectiveIsPublic && sourceOptions['multiple_auth_enabled']) {
      throw new BadRequestException(PUBLIC_MULTI_AUTH_MESSAGE);
    }

    // request-ip, not req.ip: there is no trust-proxy setting, so req.ip is the proxy for every viewer.
    const principal = user?.id ?? `ip:${requestIp.getClientIp(req)}`;
    const ticket = this.admission.tryAcquire({ workspaceId: app.organizationId, principal });
    if (ticket.ok === false) {
      // Written here, not thrown: AllExceptionsFilter drops `limit` (and `code`) from an HttpException body.
      // The other fields are the ones that filter sends. No audit locals are set, so nothing is audited.
      res.status(HttpStatus.TOO_MANY_REQUESTS).json({
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        timestamp: new Date().toISOString(),
        path: req.url,
        message: `Too many open live queries (${ticket.limit} limit)`,
        code: 'STREAM_LIMIT',
        limit: ticket.limit,
      });
      return;
    }

    const queryStatus = new DataQueryStatus();
    queryStatus.setOptions(parsedQueryOptions);
    let failure: StreamFailure;

    const controller = new AbortController();
    let entry: { pump: SsePump; controller: AbortController } | undefined;
    // Idempotent: aborting and releasing twice are both safe.
    const finish = () => {
      controller.abort();
      ticket.release();
      if (entry) this.active.delete(entry);
    };

    // Everything after tryAcquire runs inside this try, so a throw anywhere (header writes included) frees the slot.
    try {
      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders();

      const pump = new SsePump(
        {
          write: (chunk) => {
            res.write(chunk);
            // compression() (main.ts) buffers unless flushed after every write, heartbeats included.
            (res as Response & { flush?: () => void }).flush?.();
          },
          end: () => res.end(),
          get writableLength() {
            return res.writableLength;
          },
        },
        this.limits
      );
      entry = { pump, controller };
      this.active.add(entry);
      // res, not req: since Node 16 a request's 'close' fires once its body is read, not when the client leaves.
      res.on('close', () => {
        finish();
        pump.close();
      });
      // The client may have left during the awaits above, before the listener existed: its 'close' is gone.
      if (res.destroyed || res.writableEnded || req.socket?.destroyed) {
        pump.close();
        return;
      }

      pump.start(body.preview ? this.limits.previewMaxDurationMs : this.limits.maxDurationMs, () => {
        finish();
        pump.end('max_duration');
      });
      // The open frame waits for the source (e.g. Kafka partitions assigned): the app reports success on it. A plugin
      // that never calls ready() gets it with its first delivery.
      const maxBufferSize = effectiveBufferSize(parsedQueryOptions['buffer_size'], this.limits.maxBufferSize);
      const ready = () => pump.sendOpen(maxBufferSize);

      try {
        await plugin.subscribe(
          sourceOptions,
          parsedQueryOptions,
          `${dataSource.id}-${dataSourceOptions.environmentId}`,
          dataSourceOptions.updatedAt,
          {
            user: user ? { id: user.id } : undefined,
            app: { id: app.id, isPublic: !!effectiveIsPublic },
            signal: controller.signal,
            limits: { maxInitialMessages: this.limits.maxInitialMessages },
            resumeFrom: body.resumeFrom,
            ready,
            emit: (messages: StreamMessage[]) => {
              ready();
              pump.push(messages);
            },
            reportDropped: (count: number) => {
              ready();
              pump.reportDropped(count);
            },
          }
        );
        if (!controller.signal.aborted) pump.end('source_closed');
      } catch (error) {
        if (!controller.signal.aborted) {
          failure = error as StreamFailure;
          this.logger.warn(`Stream for query ${dataQueryId} failed: ${failure?.message}`);
          pump.error(
            String(failure?.data?.code ?? 'SOURCE_ERROR'),
            failure?.message || 'Stream failed',
            failure?.data?.retryable === true,
            typeof failure?.description === 'string' ? failure.description : undefined
          );
        }
      }
    } finally {
      finish();
      // Only an admitted stream is audited: a refusal returns or throws before this, as a refused run is not audited.
      if (failure)
        queryStatus.setFailure({ message: failure.message, description: failure.description, data: failure.data });
      else queryStatus.setSuccess();
      if (user)
        res.locals[AUDIT_LOGS_REQUEST_CONTEXT_KEY] = streamAuditData(user, dataQuery, app, resolved, queryStatus);
    }
  }

  beforeApplicationShutdown(): void {
    // finish() removes entries, so iterate a copy.
    for (const { pump, controller } of [...this.active]) {
      pump.end('server_shutdown');
      controller.abort();
    }
  }
}
