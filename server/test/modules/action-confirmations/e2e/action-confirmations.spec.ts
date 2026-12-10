/**
 * @group security
 *
 * Password confirmation for admin and credential actions, end to end against the real database
 * (src/modules/action-confirmations): the action is held back, the confirm window approves it with the password and its
 * one-time key, and the same request then goes through once.
 */
import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { buildTestSession, closeTestApp, createUser, initTestApp } from 'test-helper';
import { ActionConfirmationsService } from '@modules/action-confirmations/service';

const POPUP = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', 'sec-fetch-site': 'same-origin' };

describe('action confirmations', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let workspaceId: string;
  let cookie: string[];
  let admin: Awaited<ReturnType<typeof createUser>>['user'];

  beforeAll(async () => {
    ({ app } = await initTestApp({ actionConfirmations: true }));
    dataSource = app.get(DataSource);
    const created = await createUser(app, { email: 'confirm-admin@tooljet.io', groups: ['admin', 'end-user'] });
    admin = created.user;
    workspaceId = created.organization.id;
    cookie = (await buildTestSession(admin, workspaceId)).tokenCookie;
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60000);

  const server = () => request(app.getHttpServer());
  const invite = (
    email: string,
    confirmationId?: string,
    as = cookie,
    extra: Record<string, string> = {},
    workspace = workspaceId
  ) => {
    const req = server().post('/api/organization-users').set('tj-workspace-id', workspace).set('Cookie', as).set(extra);
    if (confirmationId) req.set('tj-action-confirmation', confirmationId);
    return req.send({ email, role: 'end-user' });
  };
  /** A login token for this admin's own new session, signed like the server does. */
  const sessionToken = async (fields: Record<string, unknown>) => {
    const [{ id: sessionId }] = await dataSource.query(
      `INSERT INTO user_sessions (user_id, device, expiry) VALUES ($1, 'test-agent', now() + interval '1 day') RETURNING id`,
      [admin.id]
    );
    const token = new JwtService({ secret: app.get(ConfigService).get<string>('SECRET_KEY_BASE') }).sign({
      sessionId,
      username: admin.id,
      sub: admin.email,
      organizationIds: [workspaceId],
      ...fields,
    });
    return [`tj_auth_token=${token}`];
  };
  const userExists = async (email: string) =>
    (await dataSource.query('SELECT 1 FROM users WHERE email = $1', [email])).length > 0;

  /** Opens the confirm window and reads its one-time key. */
  const openWindow = async (id: string) => {
    const res = await server().get(`/api/action-confirmations/${id}/page`).set(POPUP).expect(200);
    const [, json] = /<script type="application\/json" id="confirmation">([^<]*)<\/script>/.exec(res.text);
    return { html: res.text, ...(JSON.parse(json) as { pageKey: string; approveUrl: string }) };
  };
  const approve = (id: string, body: Record<string, unknown>) =>
    server().post(`/api/action-confirmations/${id}/approve`).send(body);
  const service = () => app.get(ActionConfirmationsService);
  const status = async (id: string) =>
    (
      await server()
        .get(`/api/action-confirmations/${id}`)
        .set('tj-workspace-id', workspaceId)
        .set('Cookie', cookie)
        .expect(200)
    ).body.status;

  /** Asks for the action, approves it in the confirm window, and returns the confirmation id. */
  const confirmedInvite = async (email: string) => {
    const held = await invite(email).expect(428);
    const { pageKey } = await openWindow(held.body.confirmationId);
    await approve(held.body.confirmationId, { password: 'password', pageKey }).expect(204);
    return held.body.confirmationId as string;
  };

  it('should hold back the action until it is confirmed, and do nothing meanwhile', async () => {
    const res = await invite('held@tooljet.io').expect(428);
    expect(res.body.reason).toBe('action_confirmation_required');
    expect(res.body.confirmationId).toMatch(/^[0-9a-f-]{36}$/);
    expect(await userExists('held@tooljet.io')).toBe(false);
    expect(await status(res.body.confirmationId)).toBe('pending');
  });

  it('should show the exact action in the confirm window', async () => {
    const held = await invite('shown@tooljet.io').expect(428);
    const { html, approveUrl } = await openWindow(held.body.confirmationId);
    expect(html).toContain('Invite a user to the workspace');
    expect(html).toContain('shown@tooljet.io');
    expect(html).toContain('confirm-admin@tooljet.io');
    expect(approveUrl).toBe(`/api/action-confirmations/${held.body.confirmationId}/approve`);
  });

  it('should let the action through once after the password is confirmed', async () => {
    const id = await confirmedInvite('confirmed@tooljet.io');
    expect(await status(id)).toBe('approved');
    await invite('confirmed@tooljet.io', id).expect(201);
    expect(await userExists('confirmed@tooljet.io')).toBe(true);
    expect(await status(id)).toBe('used');
    // Used up: sending the very same request again is held back again.
    await invite('confirmed@tooljet.io', id).expect(428);
  });

  it('should not let an approval carry a different action', async () => {
    const id = await confirmedInvite('approved-one@tooljet.io');
    await invite('swapped@tooljet.io', id).expect(428);
    expect(await userExists('swapped@tooljet.io')).toBe(false);
  });

  it("should not let another session use the user's approval", async () => {
    const id = await confirmedInvite('own-session@tooljet.io');
    const otherSession = (await buildTestSession(admin, workspaceId)).tokenCookie;
    await invite('own-session@tooljet.io', id, otherSession).expect(428);
    expect(await userExists('own-session@tooljet.io')).toBe(false);
  });

  it('should refuse a wrong password, and end the confirmation after too many', async () => {
    const held = await invite('guessed@tooljet.io').expect(428);
    const id = held.body.confirmationId;
    const { pageKey } = await openWindow(id);
    for (let i = 0; i < 5; i++) await approve(id, { password: 'wrong', pageKey }).expect(401);
    await approve(id, { password: 'password', pageKey }).expect(410);
    expect(await status(id)).toBe('expired');
    await invite('guessed@tooljet.io', id).expect(428);
  });

  it('should not approve with the password alone: the window key is needed', async () => {
    const held = await invite('no-key@tooljet.io').expect(428);
    const id = held.body.confirmationId;
    await approve(id, { password: 'password' }).expect(403);
    await openWindow(id);
    await approve(id, { password: 'password', pageKey: 'guessed' }).expect(403);
    expect(await status(id)).toBe('pending');
  });

  it('should only accept the key of the window opened last', async () => {
    const held = await invite('two-windows@tooljet.io').expect(428);
    const id = held.body.confirmationId;
    const first = await openWindow(id);
    const second = await openWindow(id);
    await approve(id, { password: 'password', pageKey: first.pageKey }).expect(403);
    await approve(id, { password: 'password', pageKey: second.pageKey }).expect(204);
  });

  it('should not hand out the key to a frame or a script', async () => {
    const held = await invite('framed@tooljet.io').expect(428);
    const id = held.body.confirmationId;
    for (const headers of [
      { ...POPUP, 'sec-fetch-dest': 'iframe' },
      { 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty', 'sec-fetch-site': 'same-origin' },
      {},
    ]) {
      const res = await server().get(`/api/action-confirmations/${id}/page`).set(headers).expect(403);
      expect(res.text).not.toContain('pageKey');
    }
    const [row] = await dataSource.query('SELECT page_key_hash FROM action_confirmations WHERE id = $1', [id]);
    expect(row.page_key_hash).toBeNull();
  });

  it("should not show a confirmation's status to another user", async () => {
    const held = await invite('private@tooljet.io').expect(428);
    const other = await createUser(app, {
      email: 'confirm-other@tooljet.io',
      groups: ['admin', 'end-user'],
      organization: { id: workspaceId } as any,
    });
    const otherCookie = (await buildTestSession(other.user, workspaceId)).tokenCookie;
    await server()
      .get(`/api/action-confirmations/${held.body.confirmationId}`)
      .set('tj-workspace-id', workspaceId)
      .set('Cookie', otherCookie)
      .expect(404);
  });

  it('should not ask a session signed in with SSO, which has no password to give', async () => {
    const sso = await sessionToken({ isPasswordLogin: false, isSSOLogin: true });
    await invite('sso-session@tooljet.io', undefined, sso).expect(201);
    expect(await userExists('sso-session@tooljet.io')).toBe(true);
  });

  describe('confirmed window', () => {
    const WANT = { 'tj-action-confirmation-want-grant': '1' };
    /** Confirms one invite, asking for a grant, and returns the grant. */
    const openWindow15 = async (email: string, as = cookie) => {
      const held = await invite(email, undefined, as).expect(428);
      const { pageKey } = await openWindow(held.body.confirmationId);
      await approve(held.body.confirmationId, { password: 'password', pageKey }).expect(204);
      const res = await invite(email, held.body.confirmationId, as, WANT).expect(201);
      return res.headers['tj-action-confirmation-grant'] as string;
    };
    const withGrant = (grant: string) => ({ 'tj-action-confirmation-grant': grant });

    it('should let later actions of the session through without asking, once asked for', async () => {
      const grant = await openWindow15('window-first@tooljet.io');
      expect(grant).toMatch(/^[A-Za-z0-9_-]{43}$/);
      await invite('window-second@tooljet.io', undefined, cookie, withGrant(grant)).expect(201);
      await invite('window-third@tooljet.io', undefined, cookie, withGrant(grant)).expect(201);
      expect(await userExists('window-third@tooljet.io')).toBe(true);
    });

    it('should not open a window unless asked', async () => {
      const id = await confirmedInvite('no-window@tooljet.io');
      const res = await invite('no-window@tooljet.io', id).expect(201);
      expect(res.headers['tj-action-confirmation-grant']).toBeUndefined();
    });

    it('should not open a second window from the same confirmation', async () => {
      const id = await confirmedInvite('one-window@tooljet.io');
      await invite('one-window@tooljet.io', id, cookie, WANT).expect(201);
      const [{ count }] = await dataSource.query(
        'SELECT count(*)::int AS count FROM action_confirmations WHERE id = $1 AND grant_hash IS NOT NULL',
        [id]
      );
      expect(count).toBe(1);
      expect(await service().openGrant(id)).toBeUndefined();
    });

    it('should end the window after its time', async () => {
      const grant = await openWindow15('window-expires@tooljet.io');
      await dataSource.query(
        `UPDATE action_confirmations SET grant_expires_at = now() - interval '1 second' WHERE grant_hash IS NOT NULL`
      );
      await invite('after-window@tooljet.io', undefined, cookie, withGrant(grant)).expect(428);
      expect(await userExists('after-window@tooljet.io')).toBe(false);
    });

    it('should keep the window open while it is used', async () => {
      const grant = await openWindow15('window-renews@tooljet.io');
      await dataSource.query(
        `UPDATE action_confirmations SET grant_expires_at = now() + interval '1 minute' WHERE grant_hash IS NOT NULL`
      );
      await invite('window-renewed@tooljet.io', undefined, cookie, withGrant(grant)).expect(201);
      const [{ minutesLeft }] = await dataSource.query(
        `SELECT extract(epoch FROM grant_expires_at - now()) / 60 AS "minutesLeft"
          FROM action_confirmations WHERE grant_hash IS NOT NULL`
      );
      expect(Number(minutesLeft)).toBeGreaterThan(14);
    });

    it('should end the window two hours after the password, even while it is used', async () => {
      const grant = await openWindow15('window-limit@tooljet.io');
      await dataSource.query(
        `UPDATE action_confirmations SET used_at = now() - interval '119 minutes' WHERE grant_hash IS NOT NULL`
      );
      await invite('window-near-limit@tooljet.io', undefined, cookie, withGrant(grant)).expect(201);
      const [{ minutesLeft }] = await dataSource.query(
        `SELECT extract(epoch FROM grant_expires_at - now()) / 60 AS "minutesLeft"
          FROM action_confirmations WHERE grant_hash IS NOT NULL`
      );
      expect(Number(minutesLeft)).toBeLessThanOrEqual(1);

      await dataSource.query(
        `UPDATE action_confirmations SET used_at = now() - interval '121 minutes' WHERE grant_hash IS NOT NULL`
      );
      await invite('window-past-limit@tooljet.io', undefined, cookie, withGrant(grant)).expect(428);
      expect(await userExists('window-past-limit@tooljet.io')).toBe(false);
    });

    it('should not work for another session, another workspace, or a made-up grant', async () => {
      const grant = await openWindow15('window-own@tooljet.io');
      const otherSession = await sessionToken({ isPasswordLogin: true });
      await invite('other-session@tooljet.io', undefined, otherSession, withGrant(grant)).expect(428);

      // The admin is also an admin of a second workspace, and the session covers both.
      const { organization: other } = await createUser(app, { email: 'window-ws-owner@tooljet.io' });
      await createUser(
        app,
        { email: 'confirm-admin@tooljet.io', groups: ['admin', 'end-user'], organization: other },
        admin
      );
      const bothWorkspaces = await sessionToken({ isPasswordLogin: true, organizationIds: [workspaceId, other.id] });
      // A window opened in this session's first workspace doesn't cover the second.
      const firstHere = await openWindow15('window-ws@tooljet.io', bothWorkspaces);
      await invite('other-ws@tooljet.io', undefined, bothWorkspaces, withGrant(firstHere), other.id).expect(428);

      await invite('made-up@tooljet.io', undefined, cookie, withGrant('made-up-grant')).expect(428);
    });
  });

  it('should hold back reading secret values, but not global constants', async () => {
    const read = (query: string) =>
      server()
        .get(`/api/organization-constants/decrypted${query}`)
        .set('tj-workspace-id', workspaceId)
        .set('Cookie', cookie);
    await read('?type=Global').expect(200);
    await read('').expect(428);
    await read('?type=Secret').expect(428);
  });
});
