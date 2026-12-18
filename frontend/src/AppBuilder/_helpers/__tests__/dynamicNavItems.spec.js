/** @jest-environment node */
import { expandDynamicNavItems, toEventActions } from '../dynamicNavItems';

const home = { id: 'p-home', handle: 'home', name: 'Home', type: 'default' };
const sales = { id: 'p-sales', handle: 'sales', name: 'Sales', type: 'default' };
const dynamicItem = (items, extra = {}) => ({ id: 'd1', name: 'Sales regions', type: 'dynamic', items, ...extra });

const scope = {
  exposedValues: { queries: { 'q-1': { data: [{ name: 'North' }, { name: 'South' }] } }, variables: {} },
  queryIds: { getRegions: 'q-1' },
  componentIds: { salesTable: 'c-1', mapPack: 'c-2' },
  componentActions: (componentId) => (componentId === 'c-1' ? ['setPage', 'selectRow'] : undefined),
};

const expand = (items, options = {}) =>
  expandDynamicNavItems([home, sales, dynamicItem(JSON.stringify(items), options.item)], {
    ...scope,
    isMobile: false,
    ...options,
  });

describe('expandDynamicNavItems', () => {
  it('leaves the pages untouched when there is no dynamic item', () => {
    const pages = [home, sales];

    expect(expandDynamicNavItems(pages, { ...scope, isMobile: false })).toEqual({ pages, warnings: [] });
  });

  it('replaces the item with one entry per array element, in array order', () => {
    const { pages, warnings } = expand([
      { type: 'default', label: 'Overview', pageHandle: 'home', icon: 'IconLayoutDashboard' },
      { type: 'url', label: 'Help', url: 'https://docs.tooljet.com' },
      { type: 'url', label: 'Same tab', url: 'https://tooljet.com', newTab: false },
    ]);

    expect(warnings).toEqual([]);
    expect(pages.map((page) => page.name)).toEqual(['Home', 'Sales', 'Overview', 'Help', 'Same tab']);
    expect(pages[2]).toMatchObject({
      type: 'default',
      targetPageId: 'p-home',
      icon: 'IconLayoutDashboard',
      sourceItemId: 'd1',
      isGeneratedAppLink: true,
    });
    expect(pages[3]).toMatchObject({ type: 'url', url: 'https://docs.tooljet.com', openIn: 'new_tab' });
    expect(pages[4]).toMatchObject({ openIn: 'same_tab' });
  });

  it('gives each entry a unique id that is also its handle, using the entry id when it has one', () => {
    const { pages } = expand([
      { type: 'url', label: 'A', url: 'a.com' },
      { type: 'url', label: 'B', url: 'b.com', id: 'b' },
    ]);
    const [a, b] = pages.slice(2);

    expect([a.id, b.id]).toEqual(['d1:dyn:0', 'd1:dyn:b']);
    expect([a.handle, b.handle]).toEqual([a.id, b.id]);
  });

  it('nests a group entry and its children under it', () => {
    const { pages } = expand([
      { type: 'group', label: 'Regions', pages: [{ type: 'default', label: 'North', pageHandle: 'sales' }] },
    ]);
    const [group, child] = pages.slice(2);

    expect(group).toMatchObject({ name: 'Regions', isPageGroup: true, isGeneratedAppLink: true });
    expect(child).toMatchObject({ name: 'North', pageGroupId: group.id, targetPageId: 'p-sales' });
  });

  it('lists a group flat when the dynamic item itself sits inside a nav group', () => {
    const { pages } = expand(
      [{ type: 'group', label: 'Regions', pages: [{ type: 'url', label: 'North', url: 'n.com' }] }],
      { item: { pageGroupId: 'nav-group' } }
    );

    expect(pages.slice(2)).toEqual([expect.objectContaining({ name: 'North', pageGroupId: 'nav-group' })]);
  });

  it('keeps only the events it can run on a custom entry and warns about each skipped one', () => {
    const events = [
      { action: 'setVariable', key: 'region', value: 'south' },
      { action: 'runQuery', query: 'getSalesByRegon' },
      { action: 'runQuery', query: 'getRegions', parameters: { region: 'south' } },
      { action: 'controlComponent', component: 'salesTable', method: 'setPage', params: [1] },
      { action: 'controlComponent', component: 'salesTable', method: 'explode' },
      { action: 'controlComponent', component: 'missingTable', method: 'setPage' },
      { action: 'switchPage', pageHandle: 'nowhere' },
      { action: 'switchPage', pageHandle: 'sales' },
      { action: 'teleport' },
    ];

    const { pages, warnings } = expand([{ type: 'custom', label: 'South sales', events }]);

    expect(pages[2].dynamicEvents).toEqual([events[0], events[2], events[3], events[7]]);
    expect(warnings).toHaveLength(5);
    expect(warnings[0]).toEqual({
      sourceItemId: 'd1',
      label: 'South sales',
      message: 'runQuery "getSalesByRegon": no query with this name.',
    });
  });

  it('does not check the action name of a component whose actions load later, such as a pack component', () => {
    const event = { action: 'controlComponent', component: 'mapPack', method: 'zoomTo', params: [3] };

    const { pages, warnings } = expand([{ type: 'custom', label: 'Zoom', events: [event] }]);

    expect(warnings).toEqual([]);
    expect(pages[2].dynamicEvents).toEqual([event]);
  });

  it('skips an invalid entry with a warning and still renders the rest', () => {
    const { pages, warnings } = expand([
      { label: 'No type', url: 'x.com' },
      { type: 'url', url: 'no-label.com' },
      { type: 'default', label: 'Ghost', pageHandle: 'ghost' },
      { type: 'teleport', label: 'Odd' },
      { type: 'group', label: 'Deep', pages: [{ type: 'group', label: 'Too deep', pages: [] }] },
      { type: 'url', label: 'Help', url: 'https://docs.tooljet.com' },
    ]);

    expect(pages.slice(2).map((page) => page.name)).toEqual(['Help']);
    expect(warnings.map((warning) => warning.label)).toEqual(['No type', 'Entry 2', 'Ghost', 'Odd', 'Too deep']);
  });

  it('leaves out entries hidden on the current device, and a group with nothing left to show', () => {
    const items = [
      { type: 'url', label: 'Desktop only', url: 'd.com', showOnMobile: false },
      { type: 'url', label: 'Mobile only', url: 'm.com', showOnDesktop: false },
      {
        type: 'group',
        label: 'Desktop group',
        pages: [{ type: 'url', label: 'D', url: 'd.com', showOnMobile: false }],
      },
    ];

    expect(
      expand(items, { isMobile: false })
        .pages.slice(2)
        .map((page) => page.name)
    ).toEqual(['Desktop only', 'Desktop group', 'D']);
    expect(
      expand(items, { isMobile: true })
        .pages.slice(2)
        .map((page) => page.name)
    ).toEqual(['Mobile only']);
  });

  it('resolves a {{ }} expression that reads a query by name', () => {
    const items = '{{queries.getRegions.data.map((r) => ({ type: "default", label: r.name, pageHandle: "sales" }))}}';

    const { pages, warnings } = expandDynamicNavItems([sales, dynamicItem(items)], { ...scope, isMobile: false });

    expect(warnings).toEqual([]);
    expect(pages.slice(1).map((page) => page.name)).toEqual(['North', 'South']);
  });

  it('shows nothing and does not warn while the bound query has no data yet', () => {
    const items = '{{queries.getRegions.data}}';
    const notLoaded = { ...scope, exposedValues: { queries: { 'q-1': {} } } };

    expect(expandDynamicNavItems([dynamicItem(items)], { ...notLoaded, isMobile: false })).toEqual({
      pages: [],
      warnings: [],
    });
  });

  it('shows nothing for an item that has no items yet', () => {
    expect(expandDynamicNavItems([dynamicItem(null)], { ...scope, isMobile: false })).toEqual({
      pages: [],
      warnings: [],
    });
  });

  it('warns once and shows nothing when the items are not an array', () => {
    for (const items of ['not json', '{"type":"url"}', '{{queries.missing.data.map((r) => r)}}']) {
      const { pages, warnings } = expandDynamicNavItems([dynamicItem(items)], { ...scope, isMobile: false });

      expect(pages).toEqual([]);
      expect(warnings).toEqual([expect.objectContaining({ sourceItemId: 'd1', label: 'Sales regions' })]);
    }
  });
});

// The app list is the menu-apps response: released apps this viewer can open (the server filters it).
describe('an app entry', () => {
  const menuApps = [
    { id: 'app-crm', name: 'CRM', slug: 'crm', folder: null },
    { id: 'app-self', name: 'Portal', slug: 'portal', folder: null },
  ];
  const expandApps = (items, options = {}) =>
    expand(items, { menuApps, currentAppId: 'app-self', currentAppSlug: 'portal', ...options });

  it('links to a released app the viewer can open, in a new tab unless newTab is false', () => {
    const { pages, warnings } = expandApps([
      { type: 'app', label: 'Customers', appSlug: 'crm' },
      { type: 'app', label: 'Same tab', appSlug: 'crm', newTab: false },
    ]);

    expect(warnings).toEqual([]);
    expect(pages.slice(2)).toEqual([
      expect.objectContaining({
        name: 'Customers',
        type: 'app',
        targetSlug: 'crm',
        openIn: 'new_tab',
        isGeneratedAppLink: true,
        sourceItemId: 'd1',
      }),
      expect.objectContaining({ name: 'Same tab', type: 'app', targetSlug: 'crm', openIn: 'same_tab' }),
    ]);
  });

  it('skips an app that is not released or that the viewer cannot open, with a warning', () => {
    const { pages, warnings } = expandApps([{ type: 'app', label: 'Billing', appSlug: 'billing' }]);

    expect(pages.map((page) => page.name)).toEqual(['Home', 'Sales']);
    expect(warnings).toEqual([
      { sourceItemId: 'd1', label: 'Billing', message: 'No released app with the slug "billing" that you can open.' },
    ]);
  });

  it('finds the app by its name with appName, since a slug is often just the app id', () => {
    const { pages, warnings } = expandApps([{ type: 'app', label: 'Customers', appName: 'CRM' }]);

    expect(warnings).toEqual([]);
    expect(pages[2]).toMatchObject({ name: 'Customers', type: 'app', targetSlug: 'crm', openIn: 'new_tab' });
  });

  it('skips an app name that is not in the list, saying what it looked for', () => {
    const { pages, warnings } = expandApps([{ type: 'app', label: 'Billing', appName: 'Billing app' }]);

    expect(pages.map((page) => page.name)).toEqual(['Home', 'Sales']);
    expect(warnings).toEqual([
      { sourceItemId: 'd1', label: 'Billing', message: 'No released app named "Billing app" that you can open.' },
    ]);
  });

  it('skips an app entry that names no app', () => {
    const { warnings } = expandApps([{ type: 'app', label: 'Nowhere' }]);

    expect(warnings).toEqual([
      { sourceItemId: 'd1', label: 'Nowhere', message: 'An app entry needs appName or appSlug.' },
    ]);
  });

  it('skips a link to the app itself, matched by id or by slug', () => {
    const byId = expandApps([{ type: 'app', label: 'Me', appSlug: 'portal' }]);
    const bySlug = expandApps([{ type: 'app', label: 'Me', appSlug: 'portal' }], { currentAppId: undefined });
    const byName = expandApps([{ type: 'app', label: 'Me', appName: 'Portal' }]);

    for (const { pages, warnings } of [byId, bySlug]) {
      expect(pages.map((page) => page.name)).toEqual(['Home', 'Sales']);
      expect(warnings).toEqual([{ sourceItemId: 'd1', label: 'Me', message: '"portal" is this app.' }]);
    }
    expect(byName.warnings).toEqual([{ sourceItemId: 'd1', label: 'Me', message: '"Portal" is this app.' }]);
  });

  it('shows nothing and does not warn while the app list is still loading', () => {
    const { pages, warnings } = expandApps([{ type: 'app', label: 'Customers', appSlug: 'crm' }], { menuApps: null });

    expect(pages.map((page) => page.name)).toEqual(['Home', 'Sales']);
    expect(warnings).toEqual([]);
  });
});

describe('toEventActions', () => {
  it('maps each event onto the Event Manager action it runs as, looking names up to ids', () => {
    const events = [
      { action: 'setVariable', key: 'region', value: 'south' },
      { action: 'runQuery', query: 'getRegions', parameters: { region: 'south' } },
      { action: 'controlComponent', component: 'salesTable', method: 'setPage', params: [1, 'x'] },
      { action: 'controlComponent', component: 'salesTable', method: 'selectRow' },
      { action: 'switchPage', pageHandle: 'sales' },
    ];

    expect(toEventActions(events, scope)).toEqual([
      { actionId: 'set-custom-variable', key: 'region', value: 'south' },
      { actionId: 'run-query', queryId: 'q-1', queryName: 'getRegions', parameters: { region: 'south' } },
      {
        actionId: 'control-component',
        componentId: 'c-1',
        componentSpecificActionHandle: 'setPage',
        componentSpecificActionParams: [{ value: 1 }, { value: 'x' }],
      },
      {
        actionId: 'control-component',
        componentId: 'c-1',
        componentSpecificActionHandle: 'selectRow',
        componentSpecificActionParams: [],
      },
      { actionId: 'switch-page', pageHandle: 'sales' },
    ]);
  });
});
