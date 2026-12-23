/**
 * "Add ToolJet app" items have two scopes: Single app (saved type 'app') and All released apps
 * (saved type 'all_apps'). changeAppNavItemScope moves an item between them against the real
 * composed store, with the autosave requests captured at the HTTP boundary. Only `type` is saved,
 * one request per switch, queued per item; label, hide setting, target and open-in carry across.
 */
import '@/test/setupMsw';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import useStore from '@/AppBuilder/_stores/store';

const PAGES_URL = 'http://localhost:3000/api/v2/apps/:appId/versions/:versionId/pages';
const state = () => useStore.getState();
const hop = () => new Promise((resolve) => setTimeout(resolve, 0));
async function settle() {
  for (let i = 0; i < 10; i++) await hop();
}

const singleApp = (overrides = {}) => ({
  id: 'nav-app',
  name: 'Payroll',
  handle: 'payroll',
  type: 'app',
  targetCorelationId: 'co-payroll',
  openIn: 'same_tab',
  hidden: false,
  components: {},
  ...overrides,
});

function seedApp(pages = [singleApp()]) {
  const s = state();
  s.initializeDependencySlice('canvas');
  s.setPages([{ id: 'home-1', handle: 'home', name: 'Home', type: 'default', components: {} }, ...pages], 'canvas');
  s.setCurrentPageId('home-1', 'canvas');
  s.setComponentNameIdMapping('canvas');
  s.initDependencyGraph('canvas');
  s.setApp({ appId: 'app-1', appName: 'Portal', homePageId: 'home-1', slug: 'portal' }, 'canvas');
  s.setCurrentVersionId('version-1');
}

let saves;
beforeEach(() => {
  saves = [];
  server.use(
    http.put(PAGES_URL, async ({ request }) => {
      saves.push(await request.json());
      return HttpResponse.json({});
    })
  );
});

const navItem = (id = 'nav-app') => state().modules.canvas.pages.find((page) => page.id === id);
const resolvedHidden = (id = 'nav-app') => state().resolvedStore.modules.canvas.others.pages[id];
const hiddenNode = (id = 'nav-app') =>
  state().dependencyGraph.modules.canvas.graph.hasNode(`others.pages.${id}.hidden`);

describe('changeAppNavItemScope', () => {
  test('saves only the type, in one request, and carries label, hide, target and open-in across', async () => {
    seedApp([singleApp({ hidden: { value: '{{false}}', fxActive: true } })]);

    expect(state().changeAppNavItemScope('nav-app', 'all_apps')).toBe(true);
    await settle();

    expect(saves.map((save) => [save.pageId, save.diff])).toEqual([['nav-app', { type: 'all_apps' }]]);
    expect(navItem()).toMatchObject({
      type: 'all_apps',
      name: 'Payroll',
      hidden: { value: '{{false}}', fxActive: true },
      targetCorelationId: 'co-payroll',
      openIn: 'same_tab',
    });
  });

  test('saves rapid switches one at a time, in order, so the last choice is the one saved', async () => {
    seedApp();
    let release;
    const held = new Promise((resolve) => (release = resolve));
    server.use(
      http.put(
        PAGES_URL,
        async ({ request }) => {
          saves.push(await request.json());
          await held;
          return HttpResponse.json({});
        },
        { once: true }
      )
    );

    state().changeAppNavItemScope('nav-app', 'all_apps');
    await settle();
    state().changeAppNavItemScope('nav-app', 'app');
    await settle();

    // The second switch waits for the first instead of racing it.
    expect(saves.map((save) => save.diff.type)).toEqual(['all_apps']);

    release();
    await settle();

    expect(saves.map((save) => save.diff.type)).toEqual(['all_apps', 'app']);
    expect(navItem().type).toBe('app');
  });

  test('puts the item back on its saved scope when the save fails', async () => {
    seedApp();
    server.use(http.put(PAGES_URL, () => HttpResponse.json({ message: 'nope' }, { status: 500 }), { once: true }));

    state().changeAppNavItemScope('nav-app', 'all_apps');
    expect(navItem().type).toBe('all_apps');
    await settle();

    expect(navItem().type).toBe('app');
  });

  test('keeps a newer switch when an earlier save fails', async () => {
    seedApp([singleApp({ type: 'all_apps' })]);
    server.use(http.put(PAGES_URL, () => HttpResponse.json({ message: 'nope' }, { status: 500 }), { once: true }));

    state().changeAppNavItemScope('nav-app', 'app'); // fails
    state().changeAppNavItemScope('nav-app', 'all_apps'); // succeeds
    await settle();

    expect(navItem().type).toBe('all_apps');
    expect(saves.map((save) => save.diff.type)).toEqual(['all_apps']);
  });

  // The first save is held, then fails, after two more switches have queued behind it.
  const failFirstSaveLate = () => {
    let release;
    const held = new Promise((resolve) => (release = resolve));
    server.use(
      http.put(
        PAGES_URL,
        async ({ request }) => {
          saves.push(await request.json());
          await held;
          return HttpResponse.json({ message: 'nope' }, { status: 500 });
        },
        { once: true }
      )
    );
    return release;
  };

  test('an earlier failed save does not undo a later switch back to the same scope', async () => {
    seedApp([singleApp({ type: 'all_apps' })]);
    const release = failFirstSaveLate();

    state().changeAppNavItemScope('nav-app', 'app'); // fails, late
    state().changeAppNavItemScope('nav-app', 'all_apps');
    state().changeAppNavItemScope('nav-app', 'app');
    release();
    await settle();

    expect(saves.map((save) => save.diff.type)).toEqual(['app', 'all_apps', 'app']);
    expect(navItem().type).toBe('app');
  });

  test('the same holds in the other direction', async () => {
    seedApp();
    const release = failFirstSaveLate();

    state().changeAppNavItemScope('nav-app', 'all_apps'); // fails, late
    state().changeAppNavItemScope('nav-app', 'app');
    state().changeAppNavItemScope('nav-app', 'all_apps');
    release();
    await settle();

    expect(saves.map((save) => save.diff.type)).toEqual(['all_apps', 'app', 'all_apps']);
    expect(navItem().type).toBe('all_apps');
  });

  test('puts the item back on the last saved scope when the newest save fails', async () => {
    seedApp();
    state().changeAppNavItemScope('nav-app', 'all_apps'); // succeeds
    await settle();
    server.use(http.put(PAGES_URL, () => HttpResponse.json({ message: 'nope' }, { status: 500 }), { once: true }));

    state().changeAppNavItemScope('nav-app', 'app'); // fails
    await settle();

    expect(navItem().type).toBe('all_apps');
  });

  test('refuses a second All released apps item and saves nothing', async () => {
    seedApp([singleApp(), { id: 'nav-all', name: 'All Apps', handle: 'all-apps', type: 'all_apps', components: {} }]);

    expect(state().changeAppNavItemScope('nav-app', 'all_apps')).toBe(false);
    await settle();

    expect(navItem().type).toBe('app');
    expect(saves).toEqual([]);
  });

  // Item 1 leaves All released apps and item 2 takes it while item 1's save is still in flight.
  describe('across two items', () => {
    const twoItems = () =>
      seedApp([
        singleApp({ id: 'nav-one', handle: 'one', type: 'all_apps' }),
        singleApp({ id: 'nav-two', handle: 'two', targetCorelationId: 'co-two' }),
      ]);
    const allAppsItems = () =>
      state()
        .modules.canvas.pages.filter((page) => page.type === 'all_apps')
        .map((page) => page.id);

    test('a failed save that keeps item 1 on All released apps refuses item 2, so only one remains', async () => {
      twoItems();
      const release = failFirstSaveLate();

      expect(state().changeAppNavItemScope('nav-one', 'app')).toBe(true); // fails, late
      expect(state().changeAppNavItemScope('nav-two', 'all_apps')).toBe(true);
      release();
      await settle();

      expect(saves.map((save) => [save.pageId, save.diff.type])).toEqual([['nav-one', 'app']]);
      expect(allAppsItems()).toEqual(['nav-one']);
      expect(navItem('nav-two').type).toBe('app');
    });

    test('item 2 takes All released apps once item 1 has saved the move away from it', async () => {
      twoItems();

      state().changeAppNavItemScope('nav-one', 'app');
      state().changeAppNavItemScope('nav-two', 'all_apps');
      await settle();

      expect(saves.map((save) => [save.pageId, save.diff.type])).toEqual([
        ['nav-one', 'app'],
        ['nav-two', 'all_apps'],
      ]);
      expect(allAppsItems()).toEqual(['nav-two']);
    });
  });

  test('does nothing when the scope is unchanged', async () => {
    seedApp();

    expect(state().changeAppNavItemScope('nav-app', 'app')).toBe(false);
    await settle();

    expect(saves).toEqual([]);
  });
});

describe('hidden state across a scope switch', () => {
  test('a carried-over {{true}} hides the single link straight away', async () => {
    seedApp([singleApp({ type: 'all_apps', hidden: { value: '{{true}}', fxActive: true } })]);
    expect(resolvedHidden()).toBeUndefined();

    state().changeAppNavItemScope('nav-app', 'app');

    expect(state().getPagesVisibility('canvas', 'nav-app')).toBe(true);
  });

  test('switching to All released apps drops the single-link result and its dependency', async () => {
    seedApp([singleApp({ hidden: { value: "{{globals.currentUser.email === 'x'}}", fxActive: true } })]);
    state().resolvePageHiddenValue('canvas', false, 'nav-app', "{{globals.currentUser.email === 'x'}}");
    expect(resolvedHidden()).toBeDefined();
    expect(hiddenNode()).toBe(true);

    state().changeAppNavItemScope('nav-app', 'all_apps');

    expect(resolvedHidden()).toBeUndefined();
    expect(hiddenNode()).toBe(false);
  });

  test('an expression that reads app hides the single link after a switch', async () => {
    seedApp([singleApp({ type: 'all_apps', hidden: { value: "{{app.folder_name === 'Ops'}}", fxActive: true } })]);

    state().changeAppNavItemScope('nav-app', 'app');

    expect(state().getPagesVisibility('canvas', 'nav-app')).toBe(true);
  });

  test('an expression that reads app also hides the single link when the app loads', () => {
    seedApp([singleApp({ hidden: { value: "{{app.folder_name === 'Ops'}}", fxActive: true } })]);

    state().resolveOthers('canvas');

    expect(state().getPagesVisibility('canvas', 'nav-app')).toBe(true);
  });

  test('other expressions on a single link still resolve as before', () => {
    seedApp([singleApp({ hidden: { value: '{{1 > 2}}', fxActive: true } })]);

    state().resolveOthers('canvas');

    expect(state().getPagesVisibility('canvas', 'nav-app')).toBe(false);
  });
});
