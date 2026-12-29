/**
 * A link generated from an "All apps" item opens like a single-app link: a new tab only when
 * open-in says new_tab, the same tab otherwise (including when open-in is missing).
 */
import useStore from '@/AppBuilder/_stores/store';

const HOME = { id: 'home-1', handle: 'home', name: 'Home', type: 'default', components: {} };
const generatedLink = (openIn) => ({
  id: 'nav-all::app-payroll',
  name: 'Payroll',
  isGeneratedAppLink: true,
  targetSlug: 'payroll',
  ...(openIn ? { openIn } : {}),
});

let open;
let publicConfig;
beforeEach(() => {
  publicConfig = window.public_config;
  window.public_config = { TOOLJET_HOST: 'http://localhost:8082' };
  const s = useStore.getState();
  s.initializeDependencySlice('canvas');
  s.setPages([HOME], 'canvas');
  s.setCurrentPageId('home-1', 'canvas');
  s.setApp({ appId: 'app-1', appName: 'Portal', homePageId: 'home-1', slug: 'portal' }, 'canvas');
  open = jest.spyOn(window, 'open').mockImplementation(() => null);
});

afterEach(() => {
  open.mockRestore();
  window.public_config = publicConfig;
});

const follow = (link) => useStore.getState().switchPageWrapper(link, 'home-1', 'canvas');

test('opens in a new tab when open-in is new_tab', () => {
  expect(follow(generatedLink('new_tab'))).toBe(true);

  expect(open).toHaveBeenCalledWith(expect.stringMatching(/\/applications\/payroll$/), '_blank');
});

test('stays in the same tab when open-in is same_tab', () => {
  expect(follow(generatedLink('same_tab'))).toBe(true);

  expect(open).not.toHaveBeenCalled();
});

test('stays in the same tab when open-in is missing, as a single-app link does', () => {
  expect(follow(generatedLink(undefined))).toBe(true);

  expect(open).not.toHaveBeenCalled();
});
