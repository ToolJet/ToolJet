import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

// Keyed by route idOrName (+ run), not IP: runs before WebhookGuard, and behind a proxy every IP is the proxy's.
@Injectable()
export class WorkflowWebhookThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: { params?: { idOrName?: string; executionId?: string } }): Promise<string> {
    return `wf:${req.params?.idOrName ?? 'unknown'}:run:${req.params?.executionId ?? ''}`;
  }
}
