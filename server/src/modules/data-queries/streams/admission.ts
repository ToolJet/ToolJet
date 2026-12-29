import { QueryStreamLimits } from './limits';

export type AdmissionLimit = 'pod' | 'workspace' | 'user';
export type AdmissionResult = { ok: true; release: () => void } | { ok: false; limit: AdmissionLimit };

/** Open-stream counters for this pod only. A principal is a user id, or `ip:<address>` for anonymous viewers. */
export class StreamAdmission {
  private total = 0;
  private readonly byWorkspace = new Map<string, number>();
  private readonly byPrincipal = new Map<string, number>();

  constructor(private readonly limits: Pick<QueryStreamLimits, 'maxPerPod' | 'maxPerWorkspace' | 'maxPerUser'>) {}

  get openCount(): number {
    return this.total;
  }

  tryAcquire({ workspaceId, principal }: { workspaceId: string; principal: string }): AdmissionResult {
    if ((this.byPrincipal.get(principal) ?? 0) >= this.limits.maxPerUser) return { ok: false, limit: 'user' };
    if ((this.byWorkspace.get(workspaceId) ?? 0) >= this.limits.maxPerWorkspace)
      return { ok: false, limit: 'workspace' };
    if (this.total >= this.limits.maxPerPod) return { ok: false, limit: 'pod' };

    this.total++;
    this.bump(this.byWorkspace, workspaceId, 1);
    this.bump(this.byPrincipal, principal, 1);
    let released = false;
    return {
      ok: true,
      release: () => {
        if (released) return;
        released = true;
        this.total--;
        this.bump(this.byWorkspace, workspaceId, -1);
        this.bump(this.byPrincipal, principal, -1);
      },
    };
  }

  private bump(map: Map<string, number>, key: string, delta: number): void {
    const next = (map.get(key) ?? 0) + delta;
    if (next <= 0) map.delete(key);
    else map.set(key, next);
  }
}
