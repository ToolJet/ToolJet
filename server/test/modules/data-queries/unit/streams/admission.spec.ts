/** @group platform */
import { StreamAdmission } from '@modules/data-queries/streams/admission';

describe('StreamAdmission', () => {
  const make = () => new StreamAdmission({ maxPerPod: 3, maxPerWorkspace: 2, maxPerUser: 1 });

  it('refuses past the per-principal, per-workspace and per-pod limits, naming the limit', () => {
    const a = make();
    expect(a.tryAcquire({ workspaceId: 'w1', principal: 'u1' }).ok).toBe(true);
    expect(a.tryAcquire({ workspaceId: 'w1', principal: 'u1' })).toEqual({ ok: false, limit: 'user' });
    expect(a.tryAcquire({ workspaceId: 'w1', principal: 'u2' }).ok).toBe(true);
    expect(a.tryAcquire({ workspaceId: 'w1', principal: 'u3' })).toEqual({ ok: false, limit: 'workspace' });
    expect(a.tryAcquire({ workspaceId: 'w2', principal: 'u4' }).ok).toBe(true);
    expect(a.tryAcquire({ workspaceId: 'w3', principal: 'u5' })).toEqual({ ok: false, limit: 'pod' });
  });

  it('frees a slot on release, and a double release frees only once', () => {
    const a = make();
    const first = a.tryAcquire({ workspaceId: 'w1', principal: 'u1' });
    if (!first.ok) throw new Error('expected ok');
    first.release();
    first.release();
    expect(a.openCount).toBe(0);
    expect(a.tryAcquire({ workspaceId: 'w1', principal: 'u1' }).ok).toBe(true);
  });
});
