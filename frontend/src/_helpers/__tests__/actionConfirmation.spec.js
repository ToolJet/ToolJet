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
      network.sent.push(headers);
      if (headers.get('tj-action-confirmation-grant')) {
        return network.grantValid && headers.get('tj-action-confirmation-grant') === 'G1'
          ? json(201, { ok: true })
          : held();
      }
      if (headers.get('tj-action-confirmation') !== ID) return held();
      const wantsGrant = headers.get('tj-action-confirmation-want-grant') === '1';
      return new Response(JSON.stringify({ ok: true }), {
        status: 201,
        headers: {
          'Content-Type': 'application/json',
          ...(wantsGrant ? { 'tj-action-confirmation-grant': 'G1' } : {}),
        },
      });
    });
    network.bodies = [];
    network.sent = [];
    network.grantValid = true;
    window.history.replaceState({}, '', '/');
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

  describe('confirmed window', () => {
    /** Runs one held-back action through the dialog and the confirm window. */
    const confirmOnce = async (url) => {
      const pending = window.fetch(url, { method: 'POST', headers: { 'tj-workspace-id': 'w1' } });
      await flush();
      statuses = ['approved'];
      button('action-confirmation-review').click();
      await settle();
      return pending;
    };
    /** Sends an action and reports whether it went through without the dialog. */
    const sendWithoutDialog = async (url) => {
      const pending = window.fetch(url, { method: 'POST', headers: { 'tj-workspace-id': 'w1' } });
      await flush();
      const dialog = !!button('action-confirmation-dialog');
      if (dialog) button('action-confirmation-cancel').click();
      return { dialog, response: await pending };
    };

    it('[ACTCONF-007] on a settings page, does not ask again for the next actions', async () => {
      window.history.pushState({}, '', '/acme/workspace-settings/users');
      expect((await confirmOnce('http://tj.test/api/organization-users')).status).toBe(201);
      const next = await sendWithoutDialog('http://tj.test/api/organization-users/2/archive');
      expect(next.dialog).toBe(false);
      expect(next.response.status).toBe(201);
      expect(network.sent[network.sent.length - 1].get('tj-action-confirmation-grant')).toBe('G1');
    });

    it('[ACTCONF-008] outside the settings pages, neither asks for nor keeps a window', async () => {
      window.history.pushState({}, '', '/acme/apps/crm');
      await confirmOnce('http://tj.test/api/organization-users');
      expect(network.sent.some((h) => h.get('tj-action-confirmation-want-grant'))).toBe(false);
      expect((await sendWithoutDialog('http://tj.test/api/organization-users')).dialog).toBe(true);
    });

    it('[ACTCONF-009] drops the window when the tab opens an app, even after coming back', async () => {
      window.history.pushState({}, '', '/acme/data-sources');
      await confirmOnce('http://tj.test/api/data-sources');
      window.history.pushState({}, '', '/acme/apps/crm');
      window.history.pushState({}, '', '/acme/data-sources');
      expect((await sendWithoutDialog('http://tj.test/api/data-sources')).dialog).toBe(true);
      expect(network.sent.some((h) => h.get('tj-action-confirmation-grant'))).toBe(false);
    });

    it('[ACTCONF-010] asks again when the server has ended the window', async () => {
      window.history.pushState({}, '', '/acme/settings/smtp');
      await confirmOnce('http://tj.test/api/smtp');
      network.grantValid = false;
      expect((await sendWithoutDialog('http://tj.test/api/smtp')).dialog).toBe(true);
      // The ended grant is dropped: the next action doesn't try it again.
      expect((await sendWithoutDialog('http://tj.test/api/smtp')).dialog).toBe(true);
      expect(network.sent.filter((h) => h.get('tj-action-confirmation-grant'))).toHaveLength(1);
    });

    it('[ACTCONF-011] stops using the window 15 minutes after the last action', async () => {
      window.history.pushState({}, '', '/acme/workspace-constants');
      await confirmOnce('http://tj.test/api/organization-constants');
      await jest.advanceTimersByTimeAsync(15 * 60 * 1000);
      expect((await sendWithoutDialog('http://tj.test/api/organization-constants')).dialog).toBe(true);
      expect(network.sent.filter((h) => h.get('tj-action-confirmation-grant'))).toHaveLength(0);
    });

    it('[ACTCONF-014] keeps the window open while the user keeps working', async () => {
      window.history.pushState({}, '', '/acme/workspace-constants');
      await confirmOnce('http://tj.test/api/organization-constants');
      await jest.advanceTimersByTimeAsync(10 * 60 * 1000);
      expect((await sendWithoutDialog('http://tj.test/api/organization-constants')).dialog).toBe(false);
      // 20 minutes after the password, 10 after the last action.
      await jest.advanceTimersByTimeAsync(10 * 60 * 1000);
      expect((await sendWithoutDialog('http://tj.test/api/organization-constants')).dialog).toBe(false);
    });

    it('[ACTCONF-015] asks again two hours after the password, even while the user keeps working', async () => {
      window.history.pushState({}, '', '/acme/workspace-constants');
      await confirmOnce('http://tj.test/api/organization-constants');
      for (let minutes = 10; minutes < 120; minutes += 10) {
        await jest.advanceTimersByTimeAsync(10 * 60 * 1000);
        expect([minutes, (await sendWithoutDialog('http://tj.test/api/organization-constants')).dialog]).toEqual([
          minutes,
          false,
        ]);
      }
      await jest.advanceTimersByTimeAsync(10 * 60 * 1000);
      expect((await sendWithoutDialog('http://tj.test/api/organization-constants')).dialog).toBe(true);
    });

    it('[ACTCONF-016] inside another page, neither asks for nor keeps a window', async () => {
      const top = jest.spyOn(window, 'top', 'get').mockReturnValue({});
      try {
        window.history.pushState({}, '', '/acme/workspace-settings/users');
        await confirmOnce('http://tj.test/api/organization-users');
        expect(network.sent.some((h) => h.get('tj-action-confirmation-want-grant'))).toBe(false);
        expect((await sendWithoutDialog('http://tj.test/api/organization-users')).dialog).toBe(true);
      } finally {
        top.mockRestore();
      }
    });

    it('[ACTCONF-017] once the tab has shown a page where app code runs, never asks for a window again', async () => {
      window.history.pushState({}, '', '/acme/apps/crm');
      window.history.pushState({}, '', '/acme/workspace-settings/users');
      await confirmOnce('http://tj.test/api/organization-users');
      expect(network.sent.some((h) => h.get('tj-action-confirmation-want-grant'))).toBe(false);
      expect((await sendWithoutDialog('http://tj.test/api/organization-users')).dialog).toBe(true);
    });

    it('[ACTCONF-018] counts the page the tab was loaded for, read as the router reads it', async () => {
      jest.resetModules();
      window.fetch = network;
      window.history.replaceState({}, '', '/acme/%61pps/crm');
      require('@/_helpers/actionConfirmation').installActionConfirmation();
      window.history.pushState({}, '', '/acme/workspace-settings/users');
      await confirmOnce('http://tj.test/api/organization-users');
      expect(network.sent.some((h) => h.get('tj-action-confirmation-want-grant'))).toBe(false);
    });

    it('[ACTCONF-019] counts a page reached with the back button', async () => {
      window.history.pushState({}, '', '/acme/workspace-settings/users');
      // The browser changes the address itself, then fires popstate
      History.prototype.replaceState.call(window.history, {}, '', '/acme/workflows/w1');
      window.dispatchEvent(new PopStateEvent('popstate'));
      History.prototype.replaceState.call(window.history, {}, '', '/acme/workspace-settings/users');
      window.dispatchEvent(new PopStateEvent('popstate'));
      await confirmOnce('http://tj.test/api/organization-users');
      expect(network.sent.some((h) => h.get('tj-action-confirmation-want-grant'))).toBe(false);
    });
  });
});

describe('isSettingsPage', () => {
  const { isSettingsPage } = jest.requireActual('@/_helpers/actionConfirmation');

  it('[ACTCONF-012] counts settings, data sources and constants pages, and nothing where app code runs', () => {
    for (const path of [
      '/acme/settings/smtp',
      '/acme/workspace-settings/personal-access-tokens',
      '/acme/data-sources/123',
      '/acme/workspace-constants',
      '/acme/profile-settings',
      '/settings/all-users',
      '/profile-settings',
      '/cli/activate',
    ]) {
      expect([path, isSettingsPage(path)]).toEqual([path, true]);
    }
    for (const path of [
      '/acme/home',
      '/acme/apps/crm',
      '/acme/apps/settings',
      '/settings/apps/crm',
      '/applications/crm',
      '/acme/workflows/settings',
      '/embed-apps/x',
      '/',
    ]) {
      expect([path, isSettingsPage(path)]).toEqual([path, false]);
    }
  });

  it('[ACTCONF-013] reads the path below a sub-path install', () => {
    window.public_config = { SUB_PATH: '/tooljet/' };
    try {
      expect(isSettingsPage('/tooljet/acme/settings/smtp')).toBe(true);
      expect(isSettingsPage('/tooljet/acme/apps/crm')).toBe(false);
    } finally {
      delete window.public_config;
    }
  });
});
