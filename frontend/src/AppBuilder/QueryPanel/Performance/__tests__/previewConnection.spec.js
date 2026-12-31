import { connectPreview, recordInput, subscribeToInteraction, createPreviewCapture } from '../previewConnection';
import { isRecording, cancelRecording, startActivity } from '../recorder';

afterEach(() => {
  cancelRecording();
  document.body.replaceChildren();
});

// Break this catches: a normal embedded or released app enables the profiler just because it has a parent.
test('PF-08 only the explicitly requested draft preview connects', () => {
  const frame = document.createElement('iframe');
  document.body.appendChild(frame);
  let connection;
  frame.addEventListener('tooljet:profile', (e) => {
    connection = e.detail;
  });
  expect(connectPreview).toBeDefined();
  connectPreview(frame, false);
  expect(connection).toBeUndefined();
  connectPreview(null, true);
  expect(isRecording()).toBe(false);
  const disconnect = connectPreview(frame, true);
  expect(isRecording()).toBe(false);
  connection.start('load', false);
  expect(isRecording()).toBe(true);
  disconnect();
  expect(isRecording()).toBe(false);
});

// Break this catches: initialization and untrusted input contents appear in an interaction capture.
test('PF-09 starts on the first interaction and removes listeners after stop', () => {
  const frame = document.createElement('iframe');
  document.body.appendChild(frame);
  let connection;
  frame.addEventListener('tooljet:profile', (e) => {
    connection = e.detail;
  });
  expect(connectPreview).toBeDefined();
  const disconnect = connectPreview(frame, true);
  connection.start('interaction', false);
  startActivity({ kind: 'query', name: 'initialization' })();
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'secret' }));
  startActivity({ kind: 'query', name: 'getOrders' })();
  const recording = connection.stop();
  expect(recording.rows.map((r) => r.kind)).toEqual(['input', 'query']);
  expect(JSON.stringify(recording)).not.toMatch(/secret|initialization/);
  document.dispatchEvent(new MouseEvent('click'));
  expect(isRecording()).toBe(false);
  disconnect();
});

// Break this catches: a nested code preview bypassing the record button or forwarding arbitrary keystrokes.
test('PF-11 only accepts named actions from a nested preview while armed', () => {
  const frame = document.createElement('iframe');
  let connection;
  frame.addEventListener('tooljet:profile', (e) => {
    connection = e.detail;
  });
  const disconnect = connectPreview(frame, true);
  const changes = [];
  const unsubscribe = subscribeToInteraction((armed) => changes.push(armed));
  recordInput('click');
  expect(isRecording()).toBe(false);
  connection.start('interaction', true);
  recordInput('sensitive');
  expect(isRecording()).toBe(false);
  recordInput('click');
  recordInput('keydown');
  // Only the first input is a timeline marker. Later inputs are counted, never listed.
  const recording = connection.stop();
  expect(recording.rows.map((r) => r.name)).toEqual(['Click']);
  expect(recording.inputs).toBe(2);
  recordInput('click');
  expect(isRecording()).toBe(false);
  expect(changes).toEqual([false, true, false]);
  unsubscribe();
  disconnect();
});

// Break this catches: clicking Stop arms a false interaction or counts profiler controls as app activity.
test('VP-03 ignores preview controls and detaches direct capture after stop', () => {
  const control = document.createElement('button');
  control.setAttribute('data-preview-control', '');
  const app = document.createElement('button');
  document.body.append(control, app);
  expect(createPreviewCapture).toBeDefined();
  const api = createPreviewCapture();
  api.start('interaction', false);
  control.click();
  expect(api.isRecording()).toBe(false);
  app.click();
  control.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));
  control.click();
  expect(api.stop().rows.map((r) => r.name)).toEqual(['Click']);
  app.click();
  expect(api.isRecording()).toBe(false);
});
