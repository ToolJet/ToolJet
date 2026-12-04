import '@/test/setupMsw';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import { useConstantsListStore, ITEMS_PER_PAGE } from '../constantsListStore';

const BASE = 'http://localhost:3000/api/v2/organization-constants';
const PIN_SCOPE = { userId: 'user-1', workspaceId: 'ws-1' };
const PARAMS = {
  environmentId: 'env-1',
  type: 'Global',
  sort: 'name_asc',
  source: ['workspace', 'env'],
  pinScope: PIN_SCOPE,
};
const LOCAL_PINS_KEY = 'tj:constants-pins:user-1:ws-1';

const item = (id) => ({ kind: 'constant', id, name: id.toUpperCase(), type: 'Global', source: 'workspace' });
const listPage = (items, extra = {}) => ({
  items,
  page: 1,
  page_size: ITEMS_PER_PAGE,
  total: items.length,
  counts: { secrets: 0, globals: items.length },
  ...extra,
});

const store = () => useConstantsListStore.getState();

// Hands each list request a promise the test resolves, so responses can arrive in any order.
function deferredListHandler() {
  const pending = [];
  server.use(
    http.get(BASE, ({ request }) => {
      const url = new URL(request.url);
      return new Promise((resolve) => pending.push({ url, respond: (body) => resolve(HttpResponse.json(body)) }));
    })
  );
  return pending;
}

const waitFor = async (predicate) => {
  for (let i = 0; i < 50 && !predicate(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(predicate()).toBe(true);
};

describe('constantsListStore', () => {
  test('starts idle on page 1 with no search', () => {
    expect(store().query).toEqual({ page: 1, searchKey: '' });
    expect(store().root).toEqual({ items: [], meta: null, status: 'idle' });
    expect(store().rowSelection).toEqual({});
  });

  test('fetchList sends the store query with the caller filters and moves loading -> success', async () => {
    const pending = deferredListHandler();
    store().setSearch('api');
    store().setPage(3);

    const done = store().fetchList(PARAMS);
    expect(store().root.status).toBe('loading');
    await waitFor(() => pending.length === 1);

    expect(Object.fromEntries(pending[0].url.searchParams)).toEqual({
      environment_id: 'env-1',
      type: 'Global',
      search: 'api',
      source: 'workspace,env',
      sort: 'name_asc',
      page: '3',
      per_page: String(ITEMS_PER_PAGE),
    });

    pending[0].respond(listPage([item('a')], { page: 3, total: 101 }));
    await done;

    expect(store().root.status).toBe('success');
    expect(store().root.items).toEqual([item('a')]);
    expect(store().root.meta).toEqual({
      page: 3,
      page_size: ITEMS_PER_PAGE,
      total: 101,
      counts: { secrets: 0, globals: 1 },
    });
  });

  test('a failed fetch sets status error', async () => {
    server.use(http.get(BASE, () => HttpResponse.json({ message: 'boom' }, { status: 500 })));

    await store().fetchList(PARAMS);

    expect(store().root.status).toBe('error');
  });

  describe('a page past the end', () => {
    // Rows can disappear elsewhere between visits, leaving a remembered page number with nothing on it.
    const serve = (total) => {
      const requests = [];
      server.use(
        http.get(BASE, ({ request }) => {
          const url = new URL(request.url);
          requests.push(url);
          const page = Number(url.searchParams.get('page'));
          const lastPage = Math.max(1, Math.ceil(total / ITEMS_PER_PAGE));
          const rows = page <= lastPage && total > 0 ? [item(`p${page}`)] : [];
          return HttpResponse.json(listPage(rows, { page, total }));
        })
      );
      return requests;
    };

    test('falls back to the last page that has rows', async () => {
      const requests = serve(120);
      store().setPage(5);

      await store().fetchList(PARAMS);

      expect(requests.map((url) => url.searchParams.get('page'))).toEqual(['5', '3']);
      expect(store().query.page).toBe(3);
      expect(store().root.items.map(({ id }) => id)).toEqual(['p3']);
      expect(store().root.status).toBe('success');
    });

    test('falls back to page 1 when nothing is left', async () => {
      const requests = serve(0);
      store().setPage(2);

      await store().fetchList(PARAMS);

      expect(requests.map((url) => url.searchParams.get('page'))).toEqual(['2', '1']);
      expect(store().query.page).toBe(1);
      expect(store().root.status).toBe('success');
      expect(store().root.meta.total).toBe(0);
    });

    test('leaves a page that exists alone', async () => {
      const requests = serve(120);
      store().setPage(3);

      await store().fetchList(PARAMS);

      expect(requests).toHaveLength(1);
      expect(store().query.page).toBe(3);
    });
  });

  test('an older response never overwrites a newer one', async () => {
    const pending = deferredListHandler();

    const first = store().fetchList({ ...PARAMS, type: 'Global' });
    await waitFor(() => pending.length === 1);
    const second = store().fetchList({ ...PARAMS, type: 'Secret' });
    await waitFor(() => pending.length === 2);

    pending[1].respond(listPage([item('secret')]));
    await second;
    pending[0].respond(listPage([item('global')]));
    await first;

    expect(store().root.items).toEqual([item('secret')]);
    expect(store().root.status).toBe('success');
  });

  test('setSearch and setPage reset what depends on them', () => {
    store().setPage(4);
    store().setRowSelection({ a: true });

    store().setSearch('db');
    expect(store().query).toEqual({ page: 1, searchKey: 'db' });
    expect(store().rowSelection).toEqual({});

    store().setRowSelection({ a: true });
    store().setPage(2);
    expect(store().query.page).toBe(2);
    expect(store().rowSelection).toEqual({});
  });

  test('setRowSelection accepts a value or an updater, clearSelection empties it', () => {
    store().setRowSelection({ a: true });
    store().setRowSelection((current) => ({ ...current, b: true }));
    expect(store().rowSelection).toEqual({ a: true, b: true });

    store().clearSelection();
    expect(store().rowSelection).toEqual({});
  });

  test('removeItems drops the rows, their selection and lowers the total', async () => {
    server.use(http.get(BASE, () => HttpResponse.json(listPage([item('a'), item('b'), item('c')]))));
    await store().fetchList(PARAMS);
    store().setRowSelection({ a: true, b: true });

    store().removeItems(['a', 'missing']);

    expect(store().root.items.map(({ id }) => id)).toEqual(['b', 'c']);
    expect(store().rowSelection).toEqual({ b: true });
    expect(store().root.meta.total).toBe(2);
  });

  describe('pins', () => {
    const named = (id, name, extra = {}) => ({ ...item(id), name, pinned: false, pin_position: null, ...extra });
    const envItem = (name, extra = {}) => named(`env:Global:${name}`, name, { source: 'env', ...extra });
    const ITEMS = [named('a', 'Alpha'), named('b', 'Bravo'), named('c', 'Charlie'), envItem('Delta')];

    // Serves `rows()` for every list request and records the list, pin, reorder and unpin calls.
    function serve(rows = () => ITEMS) {
      const calls = { list: [], pin: [], reorder: [], unpin: [] };
      server.use(
        http.get(BASE, ({ request }) => {
          calls.list.push(new URL(request.url));
          return HttpResponse.json(listPage(rows()));
        }),
        http.post(`${BASE}/pins`, async ({ request }) => {
          calls.pin.push(await request.json());
          return new HttpResponse(null, { status: 204 });
        }),
        http.put(`${BASE}/pins/order`, async ({ request }) => {
          calls.reorder.push(await request.json());
          return new HttpResponse(null, { status: 204 });
        }),
        http.delete(`${BASE}/pins/:id`, ({ params }) => {
          calls.unpin.push(params.id);
          return new HttpResponse(null, { status: 204 });
        })
      );
      return calls;
    }

    const localPins = () => JSON.parse(localStorage.getItem(LOCAL_PINS_KEY) ?? '{}');
    const load = async (rows) => {
      useConstantsListStore.setState({
        query: { page: 1, searchKey: '' },
        root: { items: [], meta: null, status: 'idle' },
        pins: { Secret: [], Global: [] },
      });
      const calls = serve(rows);
      await store().fetchList(PARAMS);
      return calls;
    };

    beforeEach(() => localStorage.clear());

    test('starts with no pins for either tab', () => {
      useConstantsListStore.setState({ pins: { Secret: [], Global: [] } });
      expect(store().pins).toEqual({ Secret: [], Global: [] });
    });

    test('fetchList takes the pins from the rows the server marks pinned, in the server order', async () => {
      await load(() => [
        named('c', 'Charlie', { pinned: true, pin_position: 0 }),
        named('a', 'Alpha', { pinned: true, pin_position: 1 }),
        named('b', 'Bravo'),
      ]);

      expect(store().pins.Global).toEqual(['c', 'a']);
      expect(store().pins.Secret).toEqual([]);
    });

    test('fetchList sends this device’s pinned environment constants for the tab', async () => {
      localStorage.setItem(
        LOCAL_PINS_KEY,
        JSON.stringify({ Global: ['env:Global:Delta', 'env:Global:Echo'], Secret: ['env:Secret:S'] })
      );

      const calls = await load();

      expect(calls.list[0].searchParams.get('local_pins')).toBe('env:Global:Delta,env:Global:Echo');
    });

    test('fetchList sends no local_pins when the device has none', async () => {
      const calls = await load();

      expect(calls.list[0].searchParams.has('local_pins')).toBe(false);
    });

    test('pinConstants posts workspace constants with the type and sort, then refetches', async () => {
      const calls = await load();

      await store().pinConstants('Global', ['b', 'a'], 'name_desc');

      expect(calls.pin).toEqual([{ type: 'Global', constant_ids: ['b', 'a'], sort: 'name_desc' }]);
      expect(calls.list).toHaveLength(2);
    });

    test('pinConstants keeps environment constants on the device, in sort order, and does not call the API for them', async () => {
      const calls = await load(() => [...ITEMS, envItem('Echo')]);

      await store().pinConstants('Global', ['env:Global:Echo', 'env:Global:Delta'], 'name_asc');

      expect(calls.pin).toEqual([]);
      expect(localPins().Global).toEqual(['env:Global:Delta', 'env:Global:Echo']);
      expect(calls.list[1].searchParams.get('local_pins')).toBe('env:Global:Delta,env:Global:Echo');
    });

    test('pinConstants handles a mix of workspace and environment constants', async () => {
      const calls = await load();

      await store().pinConstants('Global', ['a', 'env:Global:Delta'], 'name_asc');

      expect(calls.pin).toEqual([{ type: 'Global', constant_ids: ['a'], sort: 'name_asc' }]);
      expect(localPins().Global).toEqual(['env:Global:Delta']);
    });

    test('pinConstants rejects when the API fails and writes nothing to the device', async () => {
      await load();
      server.use(http.post(`${BASE}/pins`, () => HttpResponse.json({ message: 'no' }, { status: 500 })));

      await expect(store().pinConstants('Global', ['a', 'env:Global:Delta'], 'name_asc')).rejects.toBeTruthy();

      expect(localPins().Global).toBeUndefined();
    });

    test('unpinConstants deletes workspace pins and drops environment pins from the device', async () => {
      localStorage.setItem(LOCAL_PINS_KEY, JSON.stringify({ Global: ['env:Global:Delta'] }));
      const calls = await load();

      await store().unpinConstants('Global', ['a', 'b', 'env:Global:Delta']);

      expect(calls.unpin.sort()).toEqual(['a', 'b']);
      expect(localPins().Global).toEqual([]);
      expect(calls.list).toHaveLength(2);
    });

    test('movePin reorders at once, then sends only the workspace pins in their new order', async () => {
      const calls = await load(() => [
        named('a', 'Alpha', { pinned: true, pin_position: 0 }),
        named('b', 'Bravo', { pinned: true, pin_position: 1 }),
        named('c', 'Charlie', { pinned: true, pin_position: 2 }),
      ]);

      const moved = store().movePin('Global', 'a', 2);
      expect(store().pins.Global).toEqual(['b', 'c', 'a']);
      await moved;

      expect(calls.reorder).toEqual([{ type: 'Global', constant_ids: ['b', 'c', 'a'] }]);
      expect(calls.list).toHaveLength(1);
    });

    test('movePin keeps a workspace pin ahead of the environment pins', async () => {
      localStorage.setItem(LOCAL_PINS_KEY, JSON.stringify({ Global: ['env:Global:Delta'] }));
      await load(() => [
        named('a', 'Alpha', { pinned: true, pin_position: 0 }),
        named('b', 'Bravo', { pinned: true, pin_position: 1 }),
        envItem('Delta', { pinned: true, pin_position: 2 }),
      ]);

      await store().movePin('Global', 'a', 2);

      expect(store().pins.Global).toEqual(['b', 'a', 'env:Global:Delta']);
    });

    test('movePin keeps an environment pin behind the workspace pins and saves its order on the device', async () => {
      localStorage.setItem(LOCAL_PINS_KEY, JSON.stringify({ Global: ['env:Global:Delta', 'env:Global:Echo'] }));
      const calls = await load(() => [
        named('a', 'Alpha', { pinned: true, pin_position: 0 }),
        envItem('Delta', { pinned: true, pin_position: 1 }),
        envItem('Echo', { pinned: true, pin_position: 2 }),
      ]);

      await store().movePin('Global', 'env:Global:Echo', 0);

      expect(store().pins.Global).toEqual(['a', 'env:Global:Echo', 'env:Global:Delta']);
      expect(localPins().Global).toEqual(['env:Global:Echo', 'env:Global:Delta']);
      expect(calls.reorder).toEqual([]);
    });

    test('movePin refetches and rejects when the API fails, so the order snaps back', async () => {
      const calls = await load(() => [
        named('a', 'Alpha', { pinned: true, pin_position: 0 }),
        named('b', 'Bravo', { pinned: true, pin_position: 1 }),
      ]);
      server.use(http.put(`${BASE}/pins/order`, () => HttpResponse.json({ message: 'no' }, { status: 400 })));

      await expect(store().movePin('Global', 'a', 1)).rejects.toBeTruthy();

      expect(store().pins.Global).toEqual(['a', 'b']);
      expect(calls.list).toHaveLength(2);
    });

    test('removeItems prunes the removed ids from every tab', () => {
      useConstantsListStore.setState({ pins: { Secret: ['a', 's'], Global: ['a', 'b'] } });

      store().removeItems(['a']);

      expect(store().pins).toEqual({ Secret: ['s'], Global: ['b'] });
    });

    test('pinConstants rejects when this device cannot save, instead of dropping the pin silently', async () => {
      await load();
      const blocked = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('blocked');
      });

      await expect(store().pinConstants('Global', ['env:Global:Delta'], 'name_asc')).rejects.toThrow();
      blocked.mockRestore();
    });

    test('pinConstants rejects past the device pin cap and saves nothing', async () => {
      const full = Array.from({ length: 500 }, (_, i) => `env:Global:C${i}`);
      localStorage.setItem(LOCAL_PINS_KEY, JSON.stringify({ Global: full, Secret: [] }));
      await load();

      await expect(store().pinConstants('Global', ['env:Global:Delta'], 'name_asc')).rejects.toThrow(/up to 500/);
      expect(JSON.parse(localStorage.getItem(LOCAL_PINS_KEY)).Global).toEqual(full);
    });

    test('unpinConstants rejects when this device cannot save', async () => {
      localStorage.setItem(LOCAL_PINS_KEY, JSON.stringify({ Global: ['env:Global:Delta'], Secret: [] }));
      await load();
      const blocked = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('blocked');
      });

      await expect(store().unpinConstants('Global', ['env:Global:Delta'])).rejects.toThrow();
      blocked.mockRestore();
    });

    test('unpinConstants refetches and still reports the failure when one unpin fails', async () => {
      const calls = await load();
      server.use(
        http.delete(`${BASE}/pins/:id`, ({ params }) => {
          calls.unpin.push(params.id);
          return new HttpResponse(null, { status: params.id === 'b' ? 500 : 204 });
        })
      );

      await expect(store().unpinConstants('Global', ['a', 'b'])).rejects.toBeDefined();

      expect([...calls.unpin].sort()).toEqual(['a', 'b']);
      expect(calls.list).toHaveLength(2);
    });

    test('movePin sends its saves one at a time, in the order the moves were made', async () => {
      const calls = await load(() => [
        named('a', 'Alpha', { pinned: true, pin_position: 0 }),
        named('b', 'Bravo', { pinned: true, pin_position: 1 }),
        named('c', 'Charlie', { pinned: true, pin_position: 2 }),
      ]);
      const releases = [];
      server.use(
        http.put(`${BASE}/pins/order`, async ({ request }) => {
          calls.reorder.push(await request.json());
          await new Promise((resolve) => releases.push(resolve));
          return new HttpResponse(null, { status: 204 });
        })
      );

      const first = store().movePin('Global', 'a', 2);
      const second = store().movePin('Global', 'a', 0);
      await waitFor(() => releases.length === 1);
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(calls.reorder).toHaveLength(1);

      releases[0]();
      await waitFor(() => releases.length === 2);
      releases[1]();
      await Promise.all([first, second]);

      expect(calls.reorder.map((call) => call.constant_ids)).toEqual([
        ['b', 'c', 'a'],
        ['a', 'b', 'c'],
      ]);
    });
  });

  describe('mutations', () => {
    const detail = { id: 'new', name: 'NEW', type: 'Global', values: [] };

    // Serves the list from `rows` and counts list requests, so a refetch is observable.
    function listFrom(rows) {
      const requests = [];
      server.use(
        http.get(BASE, ({ request }) => {
          requests.push(new URL(request.url));
          // A total that reaches the requested page, so none of these lists is past its end.
          return HttpResponse.json(listPage(rows(), { total: 3 * ITEMS_PER_PAGE }));
        })
      );
      return requests;
    }

    test('createConstant posts, refetches the current page and returns the detail', async () => {
      let rows = [item('a')];
      const requests = listFrom(() => rows);
      server.use(
        http.post(BASE, () => {
          rows = [item('a'), item('new')];
          return HttpResponse.json(detail, { status: 201 });
        })
      );
      store().setPage(2);
      await store().fetchList(PARAMS);

      await expect(store().createConstant({ name: 'NEW', type: 'Global', values: [] })).resolves.toEqual(detail);

      expect(requests).toHaveLength(2);
      expect(requests[1].searchParams.get('page')).toBe('2');
      expect(requests[1].searchParams.get('type')).toBe('Global');
      expect(store().root.items.map(({ id }) => id)).toEqual(['a', 'new']);
    });

    test('createConstant rethrows a 409 and does not refetch', async () => {
      const requests = listFrom(() => [item('a')]);
      server.use(http.post(BASE, () => HttpResponse.json({ message: 'Constant already exists' }, { status: 409 })));
      await store().fetchList(PARAMS);

      await expect(store().createConstant({ name: 'A', type: 'Global', values: [] })).rejects.toMatchObject({
        statusCode: 409,
      });
      expect(requests).toHaveLength(1);
      expect(store().root.status).toBe('success');
    });

    test('updateConstant patches and refetches', async () => {
      let body;
      const requests = listFrom(() => [item('a')]);
      server.use(
        http.patch(`${BASE}/a`, async ({ request }) => {
          body = await request.json();
          return HttpResponse.json({ ...detail, id: 'a' });
        })
      );
      await store().fetchList(PARAMS);

      const payload = { values: [{ environment_id: 'env-1', value: 'v2' }] };
      await expect(store().updateConstant('a', payload)).resolves.toMatchObject({ id: 'a' });

      expect(body).toEqual(payload);
      expect(requests).toHaveLength(2);
    });

    test('updateConstant rethrows errors', async () => {
      listFrom(() => [item('a')]);
      server.use(http.patch(`${BASE}/a`, () => HttpResponse.json({ message: 'nope' }, { status: 403 })));
      await store().fetchList(PARAMS);

      await expect(store().updateConstant('a', { values: [] })).rejects.toMatchObject({ statusCode: 403 });
    });

    test('bulkDeleteConstants deletes, clears the deleted rows from the selection and refetches', async () => {
      let rows = [item('a'), item('b')];
      const requests = listFrom(() => rows);
      server.use(
        http.post(`${BASE}/bulk-delete`, () => {
          rows = [item('b')];
          return HttpResponse.json({ deleted_ids: ['a'], skipped_ids: ['env:Global:B'] });
        })
      );
      await store().fetchList(PARAMS);
      store().setRowSelection({ a: true, 'env:Global:B': true });

      await expect(store().bulkDeleteConstants(['a', 'env:Global:B'])).resolves.toEqual({
        deleted_ids: ['a'],
        skipped_ids: ['env:Global:B'],
      });

      expect(store().rowSelection).toEqual({ 'env:Global:B': true });
      expect(requests).toHaveLength(2);
      expect(store().root.items.map(({ id }) => id)).toEqual(['b']);
    });

    test('bulkDeleteConstants steps back a page when it empties the current one', async () => {
      const requests = [];
      server.use(
        http.get(BASE, ({ request }) => {
          const url = new URL(request.url);
          requests.push(url);
          const page = Number(url.searchParams.get('page'));
          // Page 3 holds one row until it is deleted; page 2 is always full.
          const rows = page === 3 ? (requests.length === 1 ? [item('z')] : []) : [item('y')];
          // Two full pages once the last row of page 3 is deleted.
          return HttpResponse.json(listPage(rows, { page, total: page === 3 && rows.length ? 101 : 100 }));
        }),
        http.post(`${BASE}/bulk-delete`, () => HttpResponse.json({ deleted_ids: ['z'], skipped_ids: [] }))
      );
      store().setPage(3);
      await store().fetchList(PARAMS);

      await store().bulkDeleteConstants(['z']);

      expect(store().query.page).toBe(2);
      expect(requests.map((url) => url.searchParams.get('page'))).toEqual(['3', '3', '2']);
      expect(store().root.items.map(({ id }) => id)).toEqual(['y']);
    });

    test('bulkDeleteConstants rethrows errors', async () => {
      listFrom(() => [item('a')]);
      server.use(http.post(`${BASE}/bulk-delete`, () => HttpResponse.json({ message: 'nope' }, { status: 500 })));
      await store().fetchList(PARAMS);

      await expect(store().bulkDeleteConstants(['a'])).rejects.toMatchObject({ statusCode: 500 });
    });
  });
});
