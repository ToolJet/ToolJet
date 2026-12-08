/**
 * The fetch wrapper for actions the server holds back for a password confirmation (actionConfirmation.ts): it asks,
 * waits for the confirm window, and sends the same request again with the confirmation id.
 */
jest.mock('config', () => ({ apiUrl: 'http://tj.test/api' }), { virtual: true });

const ID = '6f1c1b8e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const held = () => json(428, { statusCode: 428, reason: 'action_confirmation_required', confirmationId: ID });

describe('installActionConfirmation', () => {
  let network;
  let statuses;
  let openSpy;

  beforeEach(() => {
    jest.resetModules();
    jest.useFakeTimers();
    statuses = [];
    network = jest.fn(async (input, init) => {
      const url = typeof input === 'string' ? input : input.url;
      // Sending reads a Request's body, as the real network does.
      const sentBody = input instanceof Request ? await input.text() : init?.body;
      network.bodies.push(sentBody);
      if (url.endsWith(`/action-confirmations/${ID}`)) {
        network.statusHeaders.push(new Headers(init?.headers).get('tj-workspace-id'));
        return json(200, { status: statuses.shift() ?? 'pending' });
      }
      const headers = new Headers(input instanceof Request ? input.headers : init?.headers);
      return headers.get('tj-action-confirmation') === ID ? json(201, { ok: true }) : held();
    });
    network.bodies = [];
    network.statusHeaders = [];
    window.fetch = network;
    openSpy = jest.spyOn(window, 'open').mockReturnValue({});
    require('@/_helpers/actionConfirmation').installActionConfirmation();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    jest.useRealTimers();
    openSpy.mockRestore();
  });

  const button = (cy) => document.querySelector(`[data-cy="${cy}"]`);
  /** Lets promises run until the dialog is there (the Response body is read asynchronously). */
  const flush = async () => {
    for (let i = 0; i < 50 && !button('action-confirmation-dialog'); i++) await jest.advanceTimersByTimeAsync(0);
  };
  const settle = async () => {
    for (let i = 0; i < 10; i++) await jest.advanceTimersByTimeAsync(1000);
  };

  it('[ACTCONF-001] asks, opens the confirm window and sends the same request again once confirmed', async () => {
    const pending = window.fetch('http://tj.test/api/organization-users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'tj-workspace-id': 'w1' },
      body: JSON.stringify({ email: 'bob@x.io' }),
    });
    await flush();
    expect(button('action-confirmation-dialog')).not.toBeNull();

    statuses = ['pending', 'approved'];
    button('action-confirmation-review').click();
    expect(openSpy).toHaveBeenCalledWith(
      `http://tj.test/api/action-confirmations/${ID}/page`,
      expect.any(String),
      expect.stringContaining('popup')
    );
    await settle();

    const response = await pending;
    expect(response.status).toBe(201);
    const [url, init] = network.mock.calls[network.mock.calls.length - 1];
    expect(url).toBe('http://tj.test/api/organization-users');
    expect(init.body).toBe(JSON.stringify({ email: 'bob@x.io' }));
    expect(init.headers.get('tj-action-confirmation')).toBe(ID);
    expect(init.headers.get('tj-workspace-id')).toBe('w1');
    // Asked about the confirmation as the same workspace login.
    expect(network.statusHeaders).toEqual(['w1', 'w1']);
    expect(button('action-confirmation-dialog')).toBeNull();
  });

  it('[ACTCONF-002] gives the caller the held-back response when the user cancels', async () => {
    const pending = window.fetch('http://tj.test/api/organization-users', { method: 'POST' });
    await flush();
    button('action-confirmation-cancel').click();
    const response = await pending;
    expect(response.status).toBe(428);
    expect(network).toHaveBeenCalledTimes(1);
  });

  it('[ACTCONF-003] stops waiting when the confirmation ends', async () => {
    const pending = window.fetch('http://tj.test/api/organization-users', { method: 'POST' });
    await flush();
    statuses = ['expired'];
    button('action-confirmation-review').click();
    await settle();
    expect((await pending).status).toBe(428);
  });

  it('[ACTCONF-004] sends a Request object again with its body', async () => {
    const pending = window.fetch(
      new Request('http://tj.test/api/data-sources', { method: 'POST', body: JSON.stringify({ name: 'pg' }) })
    );
    await flush();
    statuses = ['approved'];
    button('action-confirmation-review').click();
    await settle();
    expect((await pending).status).toBe(201);
    const [last] = network.mock.calls[network.mock.calls.length - 1];
    expect(last.headers.get('tj-action-confirmation')).toBe(ID);
    expect(network.bodies[network.bodies.length - 1]).toBe(JSON.stringify({ name: 'pg' }));
  });

  it('[ACTCONF-005] leaves other responses, including other 428s, alone', async () => {
    network.mockImplementationOnce(async () => json(428, { message: 'something else' }));
    expect((await window.fetch('http://tj.test/api/x')).status).toBe(428);
    network.mockImplementationOnce(async () => json(428, { reason: 'other', confirmationId: ID }));
    expect((await window.fetch('http://tj.test/api/z')).status).toBe(428);
    network.mockImplementationOnce(async () => json(200, { ok: true }));
    expect((await window.fetch('http://tj.test/api/y')).status).toBe(200);
    expect(button('action-confirmation-dialog')).toBeNull();
  });

  it('[ACTCONF-006] tells the user when the browser blocks the window', async () => {
    openSpy.mockReturnValue(null);
    window.fetch('http://tj.test/api/organization-users', { method: 'POST' });
    await flush();
    button('action-confirmation-review').click();
    expect(button('action-confirmation-dialog').textContent).toContain('Allow popups');
  });
});
