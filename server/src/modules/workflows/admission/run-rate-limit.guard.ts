import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  PayloadTooLargeException,
  ServiceUnavailableException,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RedisThrottlerStorage } from '@modules/rate-limit/redis-throttler-storage';
import { RedisRateLimiter } from '@modules/rate-limit/redis-rate-limiter';
import { RedisService } from '@modules/redis/service';
import { resolveWorkflowLimits, WorkflowLimits } from '@modules/workflows/limits/workflow-limits';
import {
  RateBucket,
  RUN_RATE_WINDOW_MS,
  RUN_STARTING_ENTRIES,
  RunCaller,
  RunEntry,
  runRateBuckets,
} from './run-rate-limits';
import { QueueDepthTracker } from './queue-depth';
import { workflowMetrics } from '@modules/workflows/governance-metrics';

const RUN_ENTRY_KEY = 'tj:workflow-run-entry';

export const RunEntryRoute = (entry: RunEntry) => SetMetadata(RUN_ENTRY_KEY, entry);

interface RunRequest {
  params?: { token?: string };
  headers?: Record<string, string | string[] | undefined>;
  user?: { id?: string };
  body?: Record<string, unknown>;
  tj_app?: { id?: string; organizationId?: string; type?: string };
  tj_workflow_query?: { options?: { workflowId?: string } };
}

/*
 *   1. Redis down: 503, except package builds;
 *   2. trigger payload size: the body becomes job data in Redis; previews exempt (large builder state);
 *   3. per-minute limits in Redis; a failed Redis call: per-pod counting, except anonymous app triggers, which are refused;
 *   4. workspace and instance backlog (QueueDepthTracker).
 */
@Injectable()
export class RunRateLimitGuard implements CanActivate {
  private readonly limits: WorkflowLimits = resolveWorkflowLimits(process.env);

  constructor(
    private readonly reflector: Reflector,
    private readonly storage: RedisThrottlerStorage,
    private readonly rateLimiter: RedisRateLimiter,
    private readonly queueDepth: QueueDepthTracker,
    private readonly redisService: RedisService
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const entry = this.reflector.get<RunEntry>(RUN_ENTRY_KEY, context.getHandler());
    if (!entry) return true;

    // Runs queue in Redis: with it down, adding the job waits minutes on retries
    if (entry !== 'build' && !this.redisReachable()) {
      workflowMetrics.admissionRefused('redis_unavailable');
      throw new ServiceUnavailableException('Workflow runs are unavailable right now. Try again later.');
    }

    const http = context.switchToHttp();
    const request = http.getRequest<RunRequest>();
    if (RUN_STARTING_ENTRIES.has(entry) && payloadBytes(request.body) > this.limits.trigger.maxPayloadBytes) {
      workflowMetrics.admissionRefused('payload_too_large');
      throw new PayloadTooLargeException(
        `The workflow input is larger than the ${this.limits.trigger.maxPayloadBytes} bytes allowed`
      );
    }

    const caller = callerOf(entry, request);
    const anonymous = entry === 'app' && !caller.userId;
    let retryAfterSeconds = 0;
    for (const bucket of runRateBuckets(entry, caller, this.limits)) {
      retryAfterSeconds = anonymous ? await this.chargeStrict(bucket) : await this.charge(bucket);
      if (retryAfterSeconds) break;
    }
    if (!retryAfterSeconds) {
      const full = !RUN_STARTING_ENTRIES.has(entry)
        ? null
        : await this.queueDepth.fullBacklog(caller.organizationId, {
            workspace: this.limits.concurrency.queuedRunsPerWorkspace,
            instance: this.limits.concurrency.queuedRunsPerInstance,
          });
      if (full) {
        workflowMetrics.admissionRefused('queue_full');
        throw new HttpException(
          full === 'workspace'
            ? 'Too many workflow runs are queued for this workspace. Try again shortly.'
            : 'Too many workflow runs are queued on this server. Try again shortly.',
          HttpStatus.TOO_MANY_REQUESTS
        );
      }
      return true;
    }

    workflowMetrics.admissionRefused('rate_limit');
    http.getResponse().setHeader('Retry-After', String(retryAfterSeconds));
    throw new HttpException(
      `Too many ${entry === 'build' ? 'package rebuilds' : 'workflow runs'}. Try again in ${retryAfterSeconds} seconds.`,
      HttpStatus.TOO_MANY_REQUESTS
    );
  }

  // ponytail: a silent network drop keeps 'ready' until the socket times out
  private redisReachable(): boolean {
    return !['reconnecting', 'close', 'end'].includes(this.redisService.getClient().status);
  }

  /** Seconds the bucket stays blocked (0 = allowed); per-pod counting if Redis is down. */
  private async charge(bucket: RateBucket): Promise<number> {
    const record = await this.storage.increment(
      `wf-run:${bucket.key}`,
      RUN_RATE_WINDOW_MS,
      bucket.limit,
      RUN_RATE_WINDOW_MS,
      'run'
    );
    return record.isBlocked ? record.timeToBlockExpire : 0;
  }

  /** Same counters as charge(), but refuses rather than counting per pod when Redis is down. */
  private async chargeStrict(bucket: RateBucket): Promise<number> {
    try {
      // The throttler storage keys its counters `${key}:${throttlerName}`; share them
      const hit = await this.rateLimiter.hit(`wf-run:${bucket.key}:run`, {
        windowMs: RUN_RATE_WINDOW_MS,
        limit: bucket.limit,
        blockMs: RUN_RATE_WINDOW_MS,
      });
      return hit.isBlocked ? Math.ceil(hit.timeToBlockExpireMs / 1000) : 0;
    } catch {
      workflowMetrics.admissionRefused('redis_unavailable');
      throw new ServiceUnavailableException(
        'Workflow runs from public apps are unavailable right now. Try again later.'
      );
    }
  }
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function payloadBytes(body: unknown): number {
  return body ? Buffer.byteLength(JSON.stringify(body)) : 0;
}

/** For app triggers request.tj_app is the calling app; the workflow comes from its saved query. */
function callerOf(entry: RunEntry, request: RunRequest): RunCaller {
  const workflowId =
    entry === 'webhook' ? request.tj_app?.id : (request.tj_workflow_query?.options?.workflowId ?? request.tj_app?.id);
  return {
    userId: request.user?.id,
    approvalToken: entry === 'approval' ? request.params?.token : undefined,
    workflowId,
    // The editor's routes resolve no app; JwtAuthGuard has checked the user belongs to this workspace
    organizationId: request.tj_app?.organizationId ?? firstHeader(request.headers?.['tj-workspace-id']),
  };
}
