import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { isUUID } from 'class-validator';

// Keyed by workflow id (+ run), not IP: runs before WebhookGuard, and behind a proxy every IP is the proxy's.
// Lower-cased: Postgres matches any case, so case variants would otherwise get their own buckets.
// Non-ids share one bucket so junk paths can't mint keys; WebhookGuard 404s them.
@Injectable()
export class WorkflowWebhookThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: { params?: { idOrName?: string; executionId?: string } }): Promise<string> {
    const id = req.params?.idOrName;
    return `wf:${isUUID(id) ? id.toLowerCase() : 'invalid'}:run:${req.params?.executionId?.toLowerCase() ?? ''}`;
  }
}
