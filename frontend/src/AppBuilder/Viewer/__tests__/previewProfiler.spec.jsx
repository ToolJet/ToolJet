import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import PreviewProfiler, { getProfilerScope, prepareProfileReload } from '../PreviewProfiler';
import { isRecording, markDisplay, startActivity } from '@/AppBuilder/QueryPanel/Performance/recorder';
import { recordInput } from '@/AppBuilder/QueryPanel/Performance/previewConnection';

const user = { current_user: { id: 'test' }, app_group_permissions: { editable_apps_id: ['orders'] } };
const preview = {
  isPreview: true,
  moduleId: 'canvas',
  appId: 'orders',
  versionId: 'v1',
  environmentId: 'dev',
  session: user,
};
const url = '/applications/orders/home?version=v1&env=dev';
const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
beforeEach(() => window.history.replaceState({ idx: 4 }, '', url));
afterEach(() => window.history.replaceState(null, '', '/'));

function mount(scope = 'orders') {
  const ref = React.createRef();
  const view = render(<PreviewProfiler ref={ref} scope={scope} />);
  return { ...view, open: () => act(() => ref.current.open()) };
}

// Break this catches: a public, embedded or read-only app gains instrumentation just from a URL parameter.
test('VP-04 only an authenticated app editor in a standalone preview gets a scope', () => {
  expect(getProfilerScope(preview)).toBeTruthy();
  expect(
    getProfilerScope({ ...preview, session: { ...user, app_group_permissions: { is_all_editable: true } } })
  ).toBeTruthy();
  for (const invalid of [
    { isPreview: false },
    { moduleMode: true },
    { moduleId: 'module-1' },
    { appType: 'module' },
    { versionId: null },
    { session: null },
    { session: { ...user, authentication_failed: true } },
    { session: { ...user, app_group_permissions: { editable_apps_id: ['other'] } } },
  ]) {
    expect(getProfilerScope({ ...preview, ...invalid })).toBeFalsy();
  }
  for (const path of [
    '/applications/orders/home',
    '/applications/orders/home?env=dev',
    url + '&compare=1',
    url + '&snapshot=1',
    '/embed-apps/orders?version=v1',
  ]) {
    window.history.replaceState({}, '', path);
    expect(getProfilerScope(preview)).toBeFalsy();
  }
});

// Break this catches: the profiler counting its own Stop or creating a second copy of the running app.
test('VP-05 interaction uses the current document and ignores the controls', async () => {
  const view = mount();
  expect(screen.queryByRole('region', { name: 'Profiler' })).toBeNull();
  view.open();
  click('Record interaction');
  expect(document.querySelector('iframe')).toBeNull();
  click('Stop recording');
  expect(screen.getByText(/No interaction captured/)).toBeVisible();
  click('Record interaction');
  recordInput('click');
  startActivity({ kind: 'query', entityId: 'q', name: 'getOrders' })();
  click('Stop recording');
  const timeline = await screen.findByRole('region', { name: 'Performance timeline' });
  expect(within(timeline).getAllByRole('button')).toHaveLength(2);
  expect(timeline).toHaveTextContent('getOrders');
  expect(screen.queryByRole('button', { name: 'Open query' })).toBeNull();
  click('Close profiler');
  expect(screen.queryByRole('region', { name: 'Profiler' })).toBeNull();
  view.open();
  click('Clear recording');
  expect(screen.queryByRole('region', { name: 'Performance timeline' })).toBeNull();
  click('Record interaction');
  view.unmount();
  recordInput('click');
  expect(isRecording()).toBe(false);
});

// Break this catches: recording every refresh, losing React Router state or missing first display during startup.
test('VP-06 one reload preserves route state, device and query parameters, then stops after quiet', async () => {
  jest.useFakeTimers();
  try {
    prepareProfileReload('orders', true, 'mobile');
    expect(location.search).toContain('version=v1');
    expect(location.search).toContain('layout=mobile');
    // Route normalization replaces history.state before Viewer is mounted.
    window.history.replaceState({ idx: 4 }, '', location.href);
    const view = mount();
    expect(history.state).toEqual({ idx: 4 });
    expect(isRecording()).toBe(true);
    markDisplay();
    startActivity({ kind: 'query', name: 'list' })();
    act(() => jest.advanceTimersByTime(1800));
    expect(isRecording()).toBe(false);
    expect(await screen.findByRole('region', { name: 'Performance timeline' })).toHaveTextContent('list');
    expect(screen.getByRole('group', { name: 'Recording summary' })).not.toHaveTextContent('Renders');
    view.unmount();
    mount();
    expect(isRecording()).toBe(false);
  } finally {
    jest.useRealTimers();
  }
});

// Break this catches: a delayed reload or version switch accidentally arming a different app.
test('VP-07 discards a mismatched or expired request without starting capture', () => {
  prepareProfileReload('other', false, 'desktop');
  expect(sessionStorage.getItem('tooljetProfileReload')).toBeTruthy();
  const view = mount();
  expect(sessionStorage.getItem('tooljetProfileReload')).toBeNull();
  expect(isRecording()).toBe(false);
  expect(history.state).toEqual({ idx: 4 });
  view.unmount();
  jest.useFakeTimers();
  try {
    prepareProfileReload('orders', false, 'desktop');
    jest.advanceTimersByTime(120000);
    mount();
    expect(sessionStorage.getItem('tooljetProfileReload')).toBeNull();
    expect(isRecording()).toBe(false);
    expect(history.state).toEqual({ idx: 4 });
  } finally {
    jest.useRealTimers();
  }
});

// Break this catches: blocking storage crashes an otherwise usable preview or silently refreshes it without a recording.
test('VP-08 a blocked reload request leaves interaction recording available', () => {
  const blocked = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('Storage blocked');
  });
  try {
    const view = mount();
    view.open();
    click('Record page load');
    expect(screen.getByRole('alertdialog')).toHaveTextContent(/including any that write data/);
    click('Reload and record');
    expect(screen.getByText(/allow session storage/i)).toBeVisible();
    click('Record interaction');
    expect(screen.getByRole('button', { name: 'Stop recording' })).toBeEnabled();
  } finally {
    blocked.mockRestore();
  }
});

// Break this catches: a builder who waits before clicking getting a recording cut short, or a page switch
// inside an interaction discarding it.
test('VP-09 the interaction limit counts from the first input and page changes keep the scope', () => {
  jest.useFakeTimers();
  try {
    const view = mount();
    view.open();
    click('Record interaction');
    act(() => jest.advanceTimersByTime(115000));
    recordInput('click');
    act(() => jest.advanceTimersByTime(60000));
    expect(isRecording()).toBe(true);
    act(() => jest.advanceTimersByTime(60400));
    expect(isRecording()).toBe(false);
    expect(screen.getByText(/Stopped after two minutes/)).toBeVisible();
    view.unmount();
  } finally {
    jest.useRealTimers();
  }
  window.history.replaceState({}, '', '/applications/orders/home' + url.slice(url.indexOf('?')));
  const home = getProfilerScope(preview);
  window.history.replaceState({}, '', '/applications/orders/details' + url.slice(url.indexOf('?')));
  expect(getProfilerScope(preview)).toBe(home);
});

// Break this catches: a fixed-height results panel that cannot be resized in standalone Preview.
test('VP-10 the results panel resizes from its top edge with keyboard or pointer and stays in the viewport', async () => {
  window.innerHeight = 900;
  const view = mount();
  view.open();
  expect(screen.queryByRole('separator', { name: 'Resize Profiler' })).toBeNull();
  click('Record interaction');
  recordInput('click');
  startActivity({ kind: 'query', entityId: 'q', name: 'getOrders' })();
  click('Stop recording');
  await screen.findByRole('region', { name: 'Performance timeline' });
  const panel = screen.getByRole('region', { name: 'Profiler' });
  const handle = screen.getByRole('separator', { name: 'Resize Profiler' });
  expect(handle).toHaveAttribute('aria-orientation', 'horizontal');
  const start = Number(handle.getAttribute('aria-valuenow'));
  fireEvent.keyDown(handle, { key: 'ArrowUp' });
  expect(Number(handle.getAttribute('aria-valuenow'))).toBeGreaterThan(start);
  expect(panel.style.height).toBe(handle.getAttribute('aria-valuenow') + 'px');
  fireEvent.keyDown(handle, { key: 'End' });
  expect(panel.style.height).toBe(handle.getAttribute('aria-valuemax') + 'px');
  expect(Number(handle.getAttribute('aria-valuemax'))).toBeLessThan(900);
  fireEvent.keyDown(handle, { key: 'Home' });
  expect(panel.style.height).toBe(handle.getAttribute('aria-valuemin') + 'px');
  fireEvent.pointerDown(handle, { clientY: 600, pointerId: 1, button: 0 });
  fireEvent.pointerMove(handle, { clientY: 400, pointerId: 1 });
  fireEvent.pointerUp(handle, { clientY: 400, pointerId: 1 });
  expect(panel.style.height).toBe('500px');
  view.unmount();
});
