import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/*
 * The webhook throttle, counted per workflow id or name as the route gives it (this runs before
 * WebhookGuard resolves the workflow), and per run on the run's own routes. Not per client IP:
 * behind a proxy every caller has the proxy's address.
 */
@Injectable()
export class WorkflowWebhookThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: { params?: { idOrName?: string; executionId?: string } }): Promise<string> {
    return `wf:${req.params?.idOrName ?? 'unknown'}:run:${req.params?.executionId ?? ''}`;
  }
}
