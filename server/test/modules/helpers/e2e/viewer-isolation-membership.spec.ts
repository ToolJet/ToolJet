/**
 * @group platform
 *
 * The membership check that decides whether a public app's page is served unsandboxed
 * (src/helpers/viewer-isolation.helper.ts `membershipCheck`), against a real database: only a live session of an
 * active user who is an active member of the app's workspace counts. Anything else gets the sandbox.
 */
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { Organization } from '@entities/organization.entity';
import { buildTestSession, closeTestApp, createUser, initTestApp } from 'test-helper';
import { membershipCheck } from 'src/helpers/viewer-isolation.helper';

const tokenOf = (cookies: string[]) => cookies[0].split(';')[0].slice('tj_auth_token='.length);

describe('membershipCheck', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let isMember: ReturnType<typeof membershipCheck>;
  let workspace: Organization;
  let workspaceId: string;
  let otherWorkspaceId: string;
  let userId: string;
  let token: string;

  beforeAll(async () => {
    ({ app } = await initTestApp());
    dataSource = app.get(DataSource);
    isMember = membershipCheck(dataSource, app.get(ConfigService).get<string>('SECRET_KEY_BASE'));

    const { user, organization } = await createUser(app, { email: 'member@tooljet.io' });
    const { organization: other } = await createUser(app, { email: 'outsider@tooljet.io' });
    userId = user.id;
    workspace = organization;
    workspaceId = organization.id;
    otherWorkspaceId = other.id;
    token = tokenOf((await buildTestSession(user, workspaceId)).tokenCookie);
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60000);

  const sessionIdOf = (loginToken: string) => new JwtService().decode<{ sessionId: string }>(loginToken).sessionId;

  it('should count a live session of an active member of the workspace', async () => {
    expect(await isMember(token, workspaceId)).toBe(true);
  });

  it('should not count a member of another workspace', async () => {
    expect(await isMember(token, otherWorkspaceId)).toBe(false);
  });

  it('should not count an expired session', async () => {
    await dataSource.query(`UPDATE user_sessions SET expiry = now() - interval '1 minute' WHERE id = $1`, [
      sessionIdOf(token),
    ]);
    expect(await isMember(token, workspaceId)).toBe(false);
  });

  it('should not count a session that was ended (logged out)', async () => {
    await dataSource.query(`DELETE FROM user_sessions WHERE id = $1`, [sessionIdOf(token)]);
    expect(await isMember(token, workspaceId)).toBe(false);
  });

  it('should not count a member who was removed from the workspace', async () => {
    await dataSource.query(
      `UPDATE organization_users SET status = 'archived' WHERE user_id = $1 AND organization_id = $2`,
      [userId, workspaceId]
    );
    expect(await isMember(token, workspaceId)).toBe(false);
  });

  it('should not count a user who was deactivated', async () => {
    await dataSource.query(`UPDATE users SET status = 'archived' WHERE id = $1`, [userId]);
    expect(await isMember(token, workspaceId)).toBe(false);
  });

  it('should not count a token that names the workspace but has no membership behind it', async () => {
    const { user: outsider } = await createUser(app, { email: 'claims@tooljet.io' });
    const claimsWorkspace = tokenOf((await buildTestSession(outsider, workspaceId)).tokenCookie);
    expect(await isMember(claimsWorkspace, workspaceId)).toBe(false);
  });

  it("should not count a member whose login doesn't cover the workspace, as the API wouldn't", async () => {
    const { user } = await createUser(app, { email: 'two-workspaces@tooljet.io' });
    await createUser(app, { email: 'two-workspaces@tooljet.io', organization: workspace }, user);
    const elsewhere = tokenOf((await buildTestSession(user, user.defaultOrganizationId)).tokenCookie);
    expect(await isMember(elsewhere, user.defaultOrganizationId)).toBe(true);
    expect(await isMember(elsewhere, workspaceId)).toBe(false);
  });

  it('should not count a token signed with another secret', async () => {
    const payload = new JwtService().decode<Record<string, unknown>>(token);
    const forged = new JwtService({ secret: 'not-the-secret' }).sign(payload);
    expect(await isMember(forged, workspaceId)).toBe(false);
  });
});
