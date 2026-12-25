// A pull that would drop tables is refused with their list. The pull waits for the user's answer.
import '@/test/setupMsw';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import { useWorkspaceBranchesStore as store } from '@/_stores/workspaceBranchesStore';

const drop = (id) => ({ dropId: id, tableId: `table-${id}`, name: `table_${id}`, usedBy: [], keptIn: [] });

const refusal = (body) => HttpResponse.json({ message: JSON.stringify(body) }, { status: 409 });

// Each response answers one pull; the request bodies are recorded in order.
function servePulls(...responses) {
  const bodies = [];
  server.use(
    http.post('*/workspace-branches/pull', async ({ request }) => {
      bodies.push(await request.json());
      return responses[bodies.length - 1]?.() ?? HttpResponse.json({ success: true });
    }),
    http.get('*/workspace-branches/:id/uncommitted-status', () => HttpResponse.json({}))
  );
  return bodies;
}

const pull = () => store.getState().actions.pullWorkspace(undefined, 'branch-1');
const asked = async () => {
  for (let i = 0; i < 100; i++) {
    const request = store.getState().tableDropRequest;
    if (request) return request;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('the pull never asked');
};

describe('workspace pull that drops tables', () => {
  beforeEach(() => store.getState().actions.reset());

  it('should wait for the answer, then pull again with the approved drops', async () => {
    const bodies = servePulls(() => refusal({ tableDrops: [drop('a'), drop('b')] }));
    let settled = false;
    const result = pull().finally(() => (settled = true));

    const request = await asked();
    expect(request.drops.map((d) => d.name)).toEqual(['table_a', 'table_b']);
    expect(settled).toBe(false);
    expect(store.getState().isPulling).toBe(true);
    expect(bodies).toEqual([{ branchId: 'branch-1' }]);

    request.answer(true);

    await expect(result).resolves.toEqual({ success: true });
    expect(bodies[1]).toEqual({ branchId: 'branch-1', approvedTableDrops: ['a', 'b'] });
    expect(store.getState().tableDropRequest).toBeNull();
    expect(store.getState().isPulling).toBe(false);
  });

  it('should pull nothing more when cancelled', async () => {
    const bodies = servePulls(() => refusal({ tableDrops: [drop('a')] }));
    const result = pull();

    (await asked()).answer(false);

    await expect(result).resolves.toEqual({ cancelled: true });
    expect(bodies).toHaveLength(1);
    expect(store.getState().tableDropRequest).toBeNull();
    expect(store.getState().isPulling).toBe(false);
  });

  it('should ask again when the next pull finds another drop', async () => {
    const bodies = servePulls(
      () => refusal({ tableDrops: [drop('a')] }),
      () => refusal({ tableDrops: [drop('b')] })
    );
    const result = pull();
    (await asked()).answer(true);
    const second = await asked();
    expect(second.drops.map((d) => d.dropId)).toEqual(['b']);

    second.answer(true);

    await result;
    expect(bodies[2].approvedTableDrops).toEqual(['a', 'b']);
  });

  it('should cancel a question still open when another pull asks', async () => {
    servePulls(
      () => refusal({ tableDrops: [drop('a')] }),
      () => refusal({ tableDrops: [drop('a')] })
    );
    const first = pull();
    await asked();

    const second = pull();

    await expect(first).resolves.toEqual({ cancelled: true });
    (await asked()).answer(false);
    await expect(second).resolves.toEqual({ cancelled: true });
  });

  it('should cancel an open question when the store is reset', async () => {
    servePulls(() => refusal({ tableDrops: [drop('a')] }));
    const result = pull();
    await asked();

    store.getState().actions.reset();

    await expect(result).resolves.toEqual({ cancelled: true });
  });

  it('should cancel an open question when the store is set up again', async () => {
    servePulls(() => refusal({ tableDrops: [drop('a')] }));
    const result = pull();
    await asked();

    store.getState().actions.reinitialize('org-1');

    await expect(result).resolves.toEqual({ cancelled: true });
  });

  it.each([
    ['a conflict list', () => refusal({ conflictGroups: [{ type: 'app' }] })],
    ['a plain message', () => HttpResponse.json({ message: 'A pull is already running' }, { status: 409 })],
  ])('should leave a 409 with %s to the caller', async (_, response) => {
    servePulls(response);

    await expect(pull()).rejects.toMatchObject({ statusCode: 409 });
    expect(store.getState().tableDropRequest).toBeNull();
    expect(store.getState().isPulling).toBe(false);
  });
});
