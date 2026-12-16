import { expect } from 'chai';

import { syncApp } from '../../../src/lib/app/remote';
import type { AppJson } from '../../../src/lib/app/project';
import type { Session } from '../../../src/lib/app/session';

/*
  A new app opens on the page ToolJet created with it (handle `home`, empty). When the project's code page has another
  handle, `dev` and `publish` add it as a new page, so the code page becomes the home page unless someone already
  built on the current one.
*/

const library = { id: 'lib-1', correlationId: 'corr-1234', name: 'Recipes', componentName: 'App' };
const BASE = '/v2/apps/app-1/versions/ver-1';

type Page = { id: string; handle: string; name: string; components?: Record<string, unknown> };

function fakeApp(pages: Page[], homePageId: string, events: unknown[] = []): Session & { writes: string[]; homePageId: () => string } {
  const state = { pages: [...pages], homePageId };
  const writes: string[] = [];
  return {
    url: 'http://tooljet.test',
    token: 'unused',
    organizationId: 'org-1',
    email: 'dev@example.com',
    userId: 'user-1',
    writes,
    homePageId: () => state.homePageId,
    api: async (p: string, init: { method?: string; body?: any } = {}) => {
      const method = init.method ?? 'GET';
      if (method === 'GET' && p === '/apps/app-1') {
        return {
          id: 'app-1',
          name: 'Recipes',
          slug: 'recipes',
          editing_version: {
            id: 'ver-1',
            name: 'v1',
            status: 'DRAFT',
            global_settings: {},
            home_page_id: state.homePageId,
          },
          pages: JSON.parse(JSON.stringify(state.pages)),
          events,
          data_queries: [],
        };
      }
      writes.push(`${method} ${p}${p === BASE && init.body?.homePageId ? ' homePageId' : ''}`);
      if (method === 'POST' && p === `${BASE}/pages`)
        state.pages.push({ id: init.body.id, handle: init.body.handle, name: init.body.name });
      if (method === 'POST' && p === `${BASE}/components`) {
        const page = state.pages.find((pg) => pg.id === init.body.pageId)!;
        page.components = page.components ?? {};
        for (const [id, c] of Object.entries<any>(init.body.diff)) {
          page.components[id] = {
            component: { component: 'LibraryComponent', definition: { properties: c.properties } },
          };
        }
      }
      if (method === 'PUT' && p === BASE && init.body?.homePageId) state.homePageId = init.body.homePageId;
      return {};
    },
  };
}

const appJson = (handle: string): AppJson => ({
  name: 'Recipes',
  appId: 'app-1',
  codePage: { handle, name: 'Recipes' },
  routes: [{ id: 'home', path: '/', title: 'Home' }],
});

describe('syncApp and the home page', () => {
  it('makes a new code page the home page when the home page is the empty page the app was created with', async () => {
    const session = fakeApp([{ id: 'p-default', handle: 'home', name: 'Home', components: {} }], 'p-default');
    const sync = await syncApp(session, appJson('index'), library, 'dev:user-1');
    expect(session.homePageId()).to.equal(sync.codePageId);
    expect(sync.madeHome).to.equal(true);
    expect(sync.otherHome).to.equal(undefined);
    expect(session.writes.filter((w) => w.endsWith('homePageId'))).to.deep.equal([`PUT ${BASE} homePageId`]);
  });

  it('changes nothing when the code page already is the home page', async () => {
    const session = fakeApp([{ id: 'p-default', handle: 'home', name: 'Home', components: {} }], 'p-default');
    const sync = await syncApp(session, appJson('home'), library, 'dev:user-1');
    expect(sync.codePageId).to.equal('p-default');
    expect(sync.madeHome).to.equal(false);
    expect(sync.otherHome).to.equal(undefined);
    expect(session.writes.some((w) => w.endsWith('homePageId'))).to.equal(false);
  });

  it('keeps a home page someone built on, and names it so the user can choose', async () => {
    const built = {
      id: 'p-built',
      handle: 'overview',
      name: 'Overview',
      components: { c1: { component: { component: 'Table' } } },
    };
    const session = fakeApp([built], 'p-built');
    const sync = await syncApp(session, appJson('index'), library, 'dev:user-1');
    expect(session.homePageId()).to.equal('p-built');
    expect(sync.madeHome).to.equal(false);
    expect(sync.otherHome).to.deep.equal({ handle: 'overview', name: 'Overview', empty: false });
    expect(session.writes.some((w) => w.endsWith('homePageId'))).to.equal(false);
  });

  it('keeps a home page with no components but with on-load events', async () => {
    const session = fakeApp(
      [{ id: 'p-default', handle: 'home', name: 'Home', components: {} }],
      'p-default',
      [{ id: 'e1', target: 'page', sourceId: 'p-default', event: { eventId: 'onPageLoad' } }]
    );
    const sync = await syncApp(session, appJson('index'), library, 'dev:user-1');
    expect(session.homePageId()).to.equal('p-default');
    expect(sync.madeHome).to.equal(false);
    expect(sync.otherHome).to.deep.equal({ handle: 'home', name: 'Home', empty: false });
  });

  it('switches the home page only after the code component exists', async () => {
    const session = fakeApp([{ id: 'p-default', handle: 'home', name: 'Home', components: {} }], 'p-default');
    await syncApp(session, appJson('index'), library, 'dev:user-1');
    const component = session.writes.indexOf(`POST ${BASE}/components`);
    const home = session.writes.indexOf(`PUT ${BASE} homePageId`);
    expect(component).to.be.greaterThan(-1);
    expect(home).to.be.greaterThan(component);
  });

  it('leaves the home page alone when the component cannot be created', async () => {
    const session = fakeApp([{ id: 'p-default', handle: 'home', name: 'Home', components: {} }], 'p-default');
    const api = session.api;
    session.api = async (p: string, init: { method?: string; body?: any } = {}) => {
      if (init.method === 'POST' && p === `${BASE}/components`) throw new Error('boom');
      return api(p, init);
    };
    let failed = false;
    try {
      await syncApp(session, appJson('index'), library, 'dev:user-1');
    } catch {
      failed = true;
    }
    expect(failed).to.equal(true);
    expect(session.homePageId()).to.equal('p-default');
  });

  it('does not switch an empty home page again on later syncs, once the code is linked', async () => {
    const session = fakeApp([{ id: 'p-default', handle: 'home', name: 'Home', components: {} }], 'p-default');
    const first = await syncApp(session, appJson('index'), library, 'dev:user-1');
    expect(first.madeHome).to.equal(true);
    // Someone deliberately makes the empty default page the home page again.
    await session.api(BASE, { method: 'PUT', body: { homePageId: 'p-default' } });
    const second = await syncApp(session, appJson('index'), library, 'dev:user-1');
    expect(second.madeHome).to.equal(false);
    expect(second.otherHome).to.deep.equal({ handle: 'home', name: 'Home', empty: true });
    expect(session.homePageId()).to.equal('p-default');
  });
});
