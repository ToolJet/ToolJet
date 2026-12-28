import { openQueryStream } from '@/AppBuilder/_utils/queryStreamClient';
import { authHeader, handleResponse } from '@/_helpers';

jest.mock('@/_helpers', () => ({
  authHeader: jest.fn(() => ({ 'tj-workspace-id': 'w1' })),
  handleResponse: jest.fn(() => Promise.reject({ data: { message: 'Unauthorized' }, statusCode: 401 })),
}));

// A scripted fetchEventSource: each call plays the next script, then resolves (server closed the response).
function scripted(scripts) {
  const calls = [];
  const fes = jest.fn(async (url, opts) => {
    calls.push(JSON.parse(opts.body));
    const script = scripts.shift() || { frames: [], hang: true };
    if (script.http) {
      await opts.onopen({ ok: false, status: script.http, json: async () => script.body || {} });
      return;
    }
    await opts.onopen({ ok: true, status: 200 });
    for (const [event, data] of script.frames) opts.onmessage({ event, data: JSON.stringify(data) });
    script.after?.();
    if (script.networkError) throw new Error('network');
    if (script.hang) await new Promise((resolve) => opts.signal.addEventListener('abort', resolve));
  });
  return { fes, calls };
}

// Several macrotask turns: each reconnect is a few awaits deep.
const tick = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
};

function open(fes, extra = {}) {
  const cb = { onStatus: jest.fn(), onOpen: jest.fn(), onMessages: jest.fn(), onError: jest.fn() };
  const offsets = {};
  const handle = openQueryStream({
    url: '/s',
    body: { resolvedOptions: {} },
    offsets,
    fetchEventSource: fes,
    sleep: () => Promise.resolve(),
    ...cb,
    ...extra,
  });
  return { cb, offsets, handle };
}

describe('openQueryStream', () => {
  it('delivers open and messages, and records offsets per partition', async () => {
    const { fes } = scripted([
      {
        frames: [
          ['open', { maxBufferSize: 50 }],
          [
            'messages',
            {
              messages: [
                { partition: 0, offset: 5 },
                { partition: 1, offset: 9 },
              ],
              dropped: 2,
            },
          ],
        ],
        hang: true,
      },
    ]);
    const { cb, offsets, handle } = open(fes);
    await tick();
    expect(cb.onStatus.mock.calls.map((c) => c[0])).toEqual(['connecting', 'open']);
    expect(cb.onOpen).toHaveBeenCalledWith({ maxBufferSize: 50 });
    expect(cb.onMessages).toHaveBeenCalledWith(
      [
        { partition: 0, offset: 5 },
        { partition: 1, offset: 9 },
      ],
      2
    );
    expect(offsets).toEqual({ 0: 5, 1: 9 });
    handle.close();
  });

  it('reconnects after max_duration and a network error, resuming from offsets', async () => {
    const { fes, calls } = scripted([
      {
        frames: [
          ['open', { maxBufferSize: 10 }],
          ['messages', { messages: [{ partition: 0, offset: 3 }], dropped: 0 }],
          ['end', { reason: 'max_duration' }],
        ],
      },
      { frames: [['open', { maxBufferSize: 10 }]], networkError: true },
      { frames: [['open', { maxBufferSize: 10 }]], hang: true },
    ]);
    const { cb, handle } = open(fes);
    await tick();
    await tick();
    await tick();
    expect(fes).toHaveBeenCalledTimes(3);
    expect(calls[0].resumeFrom).toBeUndefined();
    expect(calls[1].resumeFrom).toEqual({ 0: 3 });
    expect(cb.onStatus.mock.calls.map((c) => c[0])).toContain('reconnecting');
    handle.close();
  });

  it('stops without retry on an HTTP error, a non-retryable error frame, or source_closed', async () => {
    const http = scripted([{ http: 429, body: { code: 'STREAM_LIMIT', message: 'Too many' } }]);
    const a = open(http.fes);
    await tick();
    expect(http.fes).toHaveBeenCalledTimes(1);
    expect(a.cb.onError).toHaveBeenCalledWith(expect.objectContaining({ status: 429, code: 'STREAM_LIMIT' }));
    expect(a.cb.onStatus).toHaveBeenLastCalledWith('error');

    const fatal = scripted([
      {
        frames: [
          ['open', { maxBufferSize: 1 }],
          ['error', { code: 'TOPIC_NOT_FOUND', message: 'Topic not found', retryable: false }],
        ],
      },
    ]);
    const b = open(fatal.fes);
    await tick();
    expect(fatal.fes).toHaveBeenCalledTimes(1);
    expect(b.cb.onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'TOPIC_NOT_FOUND' }));

    const ended = scripted([
      {
        frames: [
          ['open', { maxBufferSize: 1 }],
          ['end', { reason: 'source_closed' }],
        ],
      },
    ]);
    const c = open(ended.fes);
    await tick();
    expect(ended.fes).toHaveBeenCalledTimes(1);
    expect(c.cb.onStatus).toHaveBeenLastCalledWith('closed');
  });

  it('close() aborts the request and never reconnects', async () => {
    const { fes } = scripted([{ frames: [['open', { maxBufferSize: 1 }]], hang: true }]);
    const { handle } = open(fes);
    await tick();
    handle.close();
    await tick();
    expect(fes).toHaveBeenCalledTimes(1);
  });
});

describe('openQueryStream reconnect and stop rules', () => {
  beforeEach(() => jest.clearAllMocks());

  const opened = ['open', { maxBufferSize: 1 }];

  it('retries after a retryable error frame, server_shutdown, and a response that closes without end', async () => {
    const { fes } = scripted([
      { frames: [opened, ['error', { code: 'SOURCE_ERROR', message: 'broker gone', retryable: true }]] },
      { frames: [opened, ['end', { reason: 'server_shutdown' }]] },
      { frames: [opened] },
      { frames: [opened], hang: true },
    ]);
    const { cb, handle } = open(fes);
    await tick();
    await tick();
    expect(fes).toHaveBeenCalledTimes(4);
    expect(cb.onError).not.toHaveBeenCalled();
    handle.close();
  });

  it('keeps a fatal error frame even if the connection then breaks', async () => {
    const { fes } = scripted([
      { frames: [opened, ['error', { code: 'AUTH', message: 'denied', retryable: false }]], networkError: true },
    ]);
    const { cb } = open(fes);
    await tick();
    expect(fes).toHaveBeenCalledTimes(1);
    expect(cb.onError).toHaveBeenCalledWith({ code: 'AUTH', message: 'denied', retryable: false });
  });

  it('reports the server exception filter body, which has a message and no code', async () => {
    const { fes } = scripted([
      { http: 429, body: { statusCode: 429, path: '/s', message: 'Too many open live queries (user limit)' } },
    ]);
    const { cb } = open(fes);
    await tick();
    expect(cb.onError).toHaveBeenCalledWith({
      status: 429,
      code: undefined,
      limit: undefined,
      message: 'Too many open live queries (user limit)',
    });
    expect(cb.onStatus).toHaveBeenLastCalledWith('error');
    expect(fes).toHaveBeenCalledTimes(1);
  });

  it('passes on code and limit from a 429 body that has them', async () => {
    const { fes } = scripted([{ http: 429, body: { code: 'STREAM_LIMIT', limit: 'user', message: 'Too many' } }]);
    const { cb } = open(fes);
    await tick();
    expect(cb.onError).toHaveBeenCalledWith({ status: 429, code: 'STREAM_LIMIT', limit: 'user', message: 'Too many' });
  });

  it('reconnects on a 5xx, with backoff and resume offsets', async () => {
    const { fes, calls } = scripted([
      { frames: [opened, ['messages', { messages: [{ partition: 0, offset: 4 }] }]] },
      { http: 502 },
      { http: 503 },
      { frames: [opened], hang: true },
    ]);
    const sleep = jest.fn(() => Promise.resolve());
    const { cb, handle } = open(fes, { sleep });
    await tick();
    await tick();
    expect(fes).toHaveBeenCalledTimes(4);
    expect(calls[3].resumeFrom).toEqual({ 0: 4 });
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([1000, 2000, 4000]);
    expect(cb.onError).not.toHaveBeenCalled();
    handle.close();
  });

  it('stops on a 403', async () => {
    const { fes } = scripted([{ http: 403, body: { message: 'You do not have access to this query' } }]);
    const { cb } = open(fes);
    await tick();
    expect(fes).toHaveBeenCalledTimes(1);
    expect(cb.onError).toHaveBeenCalledWith(expect.objectContaining({ status: 403 }));
    expect(cb.onStatus).toHaveBeenLastCalledWith('error');
    expect(handleResponse).not.toHaveBeenCalled();
  });

  it('handles a 401 like a normal query run (session expiry) and stops', async () => {
    const { fes } = scripted([{ http: 401 }]);
    const { cb } = open(fes);
    await tick();
    expect(handleResponse).toHaveBeenCalledTimes(1);
    expect(handleResponse).toHaveBeenCalledWith(expect.objectContaining({ status: 401 }));
    expect(fes).toHaveBeenCalledTimes(1);
    expect(cb.onError).toHaveBeenCalledWith(expect.objectContaining({ status: 401, message: 'Unauthorized' }));
    expect(cb.onStatus).toHaveBeenLastCalledWith('error');
  });

  it('doubles the backoff up to 30 s and starts over once messages arrive', async () => {
    const failing = () => ({ frames: [], networkError: true });
    const { fes } = scripted([
      ...Array.from({ length: 7 }, failing),
      { frames: [opened, ['messages', { messages: [], dropped: 0 }]] },
    ]);
    const sleep = jest.fn(() => Promise.resolve());
    const { handle } = open(fes, { sleep });
    await tick();
    await tick();
    await tick();
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000, 1000]);
    handle.close();
  });

  it('keeps backing off when a stream opens and fails again before any message (e.g. a denied topic)', async () => {
    const failsAfterOpen = () => ({
      frames: [opened, ['error', { code: 'SOURCE_ERROR', message: 'bad state', retryable: true }]],
    });
    const { fes } = scripted(Array.from({ length: 5 }, failsAfterOpen));
    const sleep = jest.fn(() => Promise.resolve());
    const { handle } = open(fes, { sleep });
    await tick();
    await tick();
    expect(sleep.mock.calls.slice(0, 4).map((c) => c[0])).toEqual([1000, 2000, 4000, 8000]);
    handle.close();
  });

  it('starts the backoff over after a stream stayed open 30 s, even without messages', async () => {
    let t = 0;
    const now = () => t;
    const quietThenDrop = (ms) => ({
      frames: [opened],
      networkError: true,
      after: () => (t += ms), // the connection stays open this long, then drops
    });
    const { fes } = scripted([
      quietThenDrop(1000),
      quietThenDrop(1000),
      quietThenDrop(30000),
      { frames: [], hang: true },
    ]);
    const sleep = jest.fn(() => Promise.resolve());
    const { handle } = open(fes, { sleep, now });
    await tick();
    await tick();
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([1000, 2000, 1000]);
    handle.close();
  });

  it('sends reconnectBody instead of body once the server has accepted a connection', async () => {
    const { fes, calls } = scripted([
      { http: 502 },
      {
        frames: [
          opened,
          ['messages', { messages: [{ partition: 0, offset: 1 }] }],
          ['end', { reason: 'max_duration' }],
        ],
      },
      { frames: [opened], hang: true },
    ]);
    const { handle } = open(fes, {
      body: { resolvedOptions: { a: 1 }, options: { topic: 'x' } },
      reconnectBody: { resolvedOptions: { a: 1 } },
    });
    await tick();
    await tick();
    expect(fes).toHaveBeenCalledTimes(3);
    // The 502 never reached the app server, so the authored options are sent again.
    expect(calls[0].options).toEqual({ topic: 'x' });
    expect(calls[1].options).toEqual({ topic: 'x' });
    expect(calls[2]).toEqual({ resolvedOptions: { a: 1 }, resumeFrom: { 0: 1 } });
    handle.close();
  });

  it('with stopOnMaxDuration, ends on max_duration without reconnecting or reporting an error', async () => {
    const { fes } = scripted([
      { frames: [opened, ['end', { reason: 'max_duration' }]] },
      { frames: [opened], hang: true },
    ]);
    const { cb } = open(fes, { stopOnMaxDuration: true });
    await tick();
    expect(fes).toHaveBeenCalledTimes(1);
    expect(cb.onStatus).toHaveBeenLastCalledWith('ended');
    expect(cb.onError).not.toHaveBeenCalled();
  });

  it('with stopOnMaxDuration, still reconnects after server_shutdown', async () => {
    const { fes } = scripted([
      { frames: [opened, ['end', { reason: 'server_shutdown' }]] },
      { frames: [opened], hang: true },
    ]);
    const { handle } = open(fes, { stopOnMaxDuration: true });
    await tick();
    expect(fes).toHaveBeenCalledTimes(2);
    handle.close();
  });

  it('close() during the backoff wait prevents the next connect', async () => {
    const { fes } = scripted([{ frames: [], networkError: true }]);
    let wake;
    const { handle } = open(fes, { sleep: () => new Promise((resolve) => (wake = resolve)) });
    await tick();
    handle.close();
    wake();
    await tick();
    expect(fes).toHaveBeenCalledTimes(1);
  });

  it('sends the app auth headers, read again on every connect', async () => {
    authHeader.mockReturnValueOnce({ tj_auth_token: 'first' }).mockReturnValueOnce({ tj_auth_token: 'second' });
    const { fes } = scripted([{ frames: [opened] }]);
    const { handle } = open(fes);
    await tick();
    expect(fes.mock.calls.map((c) => c[1].headers.tj_auth_token)).toEqual(['first', 'second']);
    expect(fes.mock.calls[0][1]).toEqual(expect.objectContaining({ method: 'POST', credentials: 'include' }));
    handle.close();
  });
});

describe('openQueryStream with the real fetch-event-source', () => {
  afterEach(() => jest.restoreAllMocks());

  const sse = (text) =>
    new Response(new TextEncoder().encode(text), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });

  it('parses server frames, ignores heartbeats, and leaves retrying to the client', async () => {
    const fetchSpy = jest
      .spyOn(window, 'fetch')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(
        sse(
          'event: open\ndata: {"maxBufferSize":5}\n\n: heartbeat\n\n' +
            'event: messages\ndata: {"messages":[{"partition":2,"offset":7}]}\n\n' +
            'event: end\ndata: {"reason":"source_closed"}\n\n'
        )
      );
    const sleep = jest.fn(() => Promise.resolve());
    const { cb, offsets } = open(undefined, { sleep });
    await tick();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(cb.onMessages).toHaveBeenCalledWith([{ partition: 2, offset: 7 }], 0);
    expect(offsets).toEqual({ 2: 7 });
    expect(cb.onStatus).toHaveBeenLastCalledWith('closed');
  });
});
