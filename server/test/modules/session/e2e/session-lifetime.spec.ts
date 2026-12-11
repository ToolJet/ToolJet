import { INestApplication } from '@nestjs/common';
import { createUser, initTestApp, login, closeTestApp, getDefaultDataSource } from 'test-helper';
import * as request from 'supertest';

/**
 * @group platform
 */
describe('Session lifetime', () => {
  let app: INestApplication;
  let orgId: string;
  const originalEnv = { ...process.env };

  const sessionIdFromCookie = (cookies: string[]): string => {
    const token = cookies
      .find((c) => c.startsWith('tj_auth_token='))
      .split(';')[0]
      .split('=')[1];
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString()).sessionId;
  };
  const getSession = (id: string) =>
    getDefaultDataSource()
      .query('SELECT created_at, expiry FROM user_sessions WHERE id = $1', [id])
      .then((rows) => rows[0]);

  beforeAll(async () => {
    ({ app } = await initTestApp());
    const { organization } = await createUser(app, {
      email: 'lifetime@tooljet.io',
      firstName: 'user',
      lastName: 'name',
    });
    orgId = organization.id;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60000);

  // A dead session is rejected the same way however it died; learn that status from a deleted session.
  const deadSessionStatus = async (): Promise<number> => {
    const { tokenCookie } = await login(app, 'lifetime@tooljet.io');
    await getDefaultDataSource().query('DELETE FROM user_sessions WHERE id = $1', [sessionIdFromCookie(tokenCookie)]);
    const res = await getSessionRoute(tokenCookie);
    expect(res.status).toBeGreaterThanOrEqual(400);
    return res.status;
  };

  const getSessionRoute = (cookie: string[]) =>
    request(app.getHttpServer()).get('/api/session').set('Cookie', cookie).set('tj-workspace-id', orgId);

  describe('POST /api/authenticate | Session cookie', () => {
    it('should cap the cookie Max-Age at the absolute limit when one is set', async () => {
      process.env.USER_SESSION_ABSOLUTE_EXPIRY = '60';
      const { tokenCookie } = await login(app, 'lifetime@tooljet.io');
      expect(tokenCookie.find((c) => c.startsWith('tj_auth_token='))).toMatch(/Max-Age=3600;/);
    });

    it('should keep the long Max-Age when no absolute limit is set', async () => {
      delete process.env.USER_SESSION_ABSOLUTE_EXPIRY;
      const { tokenCookie } = await login(app, 'lifetime@tooljet.io');
      expect(tokenCookie.find((c) => c.startsWith('tj_auth_token='))).toMatch(/Max-Age=63072000;/);
    });
  });

  describe('GET /api/session | Absolute limit', () => {
    it('should reject the session once it is older than the absolute limit', async () => {
      const { tokenCookie } = await login(app, 'lifetime@tooljet.io');
      await getSessionRoute(tokenCookie).expect(200);

      process.env.USER_SESSION_ABSOLUTE_EXPIRY = '1';
      await getDefaultDataSource().query(
        `UPDATE user_sessions SET created_at = NOW() - INTERVAL '2 minutes' WHERE id = $1`,
        [sessionIdFromCookie(tokenCookie)]
      );
      await getSessionRoute(tokenCookie).expect(await deadSessionStatus());
    });

    it('should slide the stored expiry forward and never past the absolute limit', async () => {
      process.env.USER_SESSION_EXPIRY = '600';
      process.env.USER_SESSION_ABSOLUTE_EXPIRY = '120';
      const { tokenCookie } = await login(app, 'lifetime@tooljet.io');
      const id = sessionIdFromCookie(tokenCookie);
      await getDefaultDataSource().query(
        `UPDATE user_sessions SET expiry = NOW() + INTERVAL '1 minute' WHERE id = $1`,
        [id]
      );

      await getSessionRoute(tokenCookie).expect(200);
      await new Promise((resolve) => setTimeout(resolve, 500)); // the extension is saved without being awaited

      const { created_at, expiry } = await getSession(id);
      expect(new Date(expiry).getTime()).toBe(new Date(created_at).getTime() + 120 * 60000);
    });
  });

  describe('PATCH /api/profile/password | Session revocation', () => {
    it('should end every session of the user, including the current one', async () => {
      const rejected = await deadSessionStatus();
      const { tokenCookie: first } = await login(app, 'lifetime@tooljet.io');
      const { tokenCookie: second } = await login(app, 'lifetime@tooljet.io');

      await request(app.getHttpServer())
        .patch('/api/profile/password')
        .set('Cookie', first)
        .set('tj-workspace-id', orgId)
        .send({ currentPassword: 'password', newPassword: 'NewPassword-123!' })
        .expect((res) => expect([200, 204]).toContain(res.status));

      await getSessionRoute(first).expect(rejected);
      await getSessionRoute(second).expect(rejected);
    });
  });
});
