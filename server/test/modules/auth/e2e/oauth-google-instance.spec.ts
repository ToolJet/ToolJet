import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createUser, initTestApp, getEntityRepository, ensureInstanceSSOConfigs, closeTestApp } from 'test-helper';
import { OAuth2Client } from 'google-auth-library';
import { Repository } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { User } from '@entities/user.entity';
import { OrganizationUser } from '@entities/organization_user.entity';

/** @group platform */
describe('OAuthController', () => {
  let app: INestApplication;
  let configService: ConfigService;
  let userRepository: Repository<User>;
  let orgUserRepository: Repository<OrganizationUser>;

  const token = 'some-Token';
  const originalDisableSignups = process.env.DISABLE_SIGNUPS;

  beforeAll(async () => {
    // CE derives the instance signup setting from DISABLE_SIGNUPS; first-time instance SSO sign-in needs it on
    process.env.DISABLE_SIGNUPS = 'false';
    ({ app } = await initTestApp());
    configService = app.get(ConfigService);
    userRepository = getEntityRepository(User);
    orgUserRepository = getEntityRepository(OrganizationUser);
    await ensureInstanceSSOConfigs();
    // Instance SSO signup now respects the real enableSignUp flag (no longer defaults to true
    // for the synthetic instance-SSO org). In CE, getSettings() reads getDefaultInstanceSettings(),
    // where ENABLE_SIGNUP derives from DISABLE_SIGNUPS — so first-user SSO signup needs this set.
    process.env.DISABLE_SIGNUPS = 'false';
  });

  afterEach(() => {
    jest.resetAllMocks();
    jest.clearAllMocks();
  });

  afterAll(async () => {
    if (originalDisableSignups === undefined) delete process.env.DISABLE_SIGNUPS;
    else process.env.DISABLE_SIGNUPS = originalDisableSignups;
    await closeTestApp(app);
  }, 60_000);

  // ---------------------------------------------------------------------------
  // Instance SSO | super-admin flows
  // ---------------------------------------------------------------------------
  describe('POST /api/oauth/sign-in/:configId | Google instance SSO (super admin)', () => {
    let current_user: User;

    beforeEach(() => {
      jest.spyOn(configService, 'get').mockImplementation((key: string) => {
        switch (key) {
          case 'SSO_GOOGLE_OAUTH2_CLIENT_ID':
            return 'google-client-id';
          case 'SSO_GIT_OAUTH2_CLIENT_ID':
            return 'git-client-id';
          case 'SSO_GIT_OAUTH2_CLIENT_SECRET':
            return 'git-secret';
          default:
            return process.env[key];
        }
      });
    });

    describe('Setup first user', () => {
      it('First user should be super admin', async () => {
        const googleVerifyMock = jest.spyOn(OAuth2Client.prototype, 'verifyIdToken');
        googleVerifyMock.mockImplementation(() => ({
          getPayload: () => ({
            sub: 'someSSOId',
            email: 'ssouser@tooljet.io',
            name: 'SSO User',
            email_verified: true,
            hd: 'tooljet.io',
          }),
        }));

        const response = await request(app.getHttpServer()).post('/api/oauth/sign-in/common/google').send({ token });

        expect(googleVerifyMock).toHaveBeenCalledWith({
          idToken: token,
          audience: 'google-client-id',
        });

        expect(response.statusCode).toBe(201);
        expect(response.body.email).toBe('ssouser@tooljet.io');
        expect(response.body.super_admin).toBe(false);
      });

      it('Second user should not be super admin', async () => {
        await createUser(app, {
          email: 'anotherUser@tooljet.io',
          userType: 'instance',
        });
        const googleVerifyMock = jest.spyOn(OAuth2Client.prototype, 'verifyIdToken');
        googleVerifyMock.mockImplementation(() => ({
          getPayload: () => ({
            sub: 'someSSOId',
            email: 'ssouser@tooljet.io',
            name: 'SSO User',
            email_verified: true,
            hd: 'tooljet.io',
          }),
        }));

        const response = await request(app.getHttpServer()).post('/api/oauth/sign-in/common/google').send({ token });

        expect(googleVerifyMock).toHaveBeenCalledWith({
          idToken: token,
          audience: 'google-client-id',
        });

        expect(response.statusCode).toBe(201);
        expect(response.body.email).toBe('ssouser@tooljet.io');
        expect(response.body.super_admin).toBe(false);
      });
    });

    describe('sign in via Google OAuth', () => {
      beforeAll(async () => {
        const { user } = await createUser(app, {
          email: 'superadmin@tooljet.io',
          userType: 'instance',
        });
        current_user = user;
      });

      it('Workspace Login - should return 201 when the super admin log in', async () => {
        const googleVerifyMock = jest.spyOn(OAuth2Client.prototype, 'verifyIdToken');
        googleVerifyMock.mockImplementation(() => ({
          getPayload: () => ({
            sub: 'someSSOId',
            email: 'ssouser@tooljet.io',
            name: 'SSO User',
            email_verified: true,
            hd: 'tooljet.io',
          }),
        }));

        await request(app.getHttpServer()).post('/api/oauth/sign-in/common/google').send({ token }).expect(201);

        expect(googleVerifyMock).toHaveBeenCalledWith({
          idToken: token,
          audience: 'google-client-id',
        });

        const orgCount = await orgUserRepository.count({ where: { userId: current_user.id } });
        expect(orgCount).toBe(1);
      });

      it('Workspace Login - should return 201 when the super admin status is invited in the organization', async () => {
        const adminUser = await userRepository.findOneOrFail({
          where: { email: 'superadmin@tooljet.io' },
        });
        await orgUserRepository.update({ userId: adminUser.id }, { status: 'invited' });

        const googleVerifyMock = jest.spyOn(OAuth2Client.prototype, 'verifyIdToken');
        googleVerifyMock.mockImplementation(() => ({
          getPayload: () => ({
            sub: 'someSSOId',
            email: 'ssouser@tooljet.io',
            name: 'SSO User',
            email_verified: true,
            hd: 'tooljet.io',
          }),
        }));

        await request(app.getHttpServer()).post('/api/oauth/sign-in/common/google').send({ token }).expect(201);

        expect(googleVerifyMock).toHaveBeenCalledWith({
          idToken: token,
          audience: 'google-client-id',
        });
      });

      it('Workspace Login - should return 201 when the super admin status is archived in the organization', async () => {
        const adminUser = await userRepository.findOneOrFail({
          where: { email: 'superadmin@tooljet.io' },
        });
        await orgUserRepository.update({ userId: adminUser.id }, { status: 'archived' });

        const googleVerifyMock = jest.spyOn(OAuth2Client.prototype, 'verifyIdToken');
        googleVerifyMock.mockImplementation(() => ({
          getPayload: () => ({
            sub: 'someSSOId',
            email: 'ssouser@tooljet.io',
            name: 'SSO User',
            email_verified: true,
            hd: 'tooljet.io',
          }),
        }));

        await request(app.getHttpServer()).post('/api/oauth/sign-in/common/google').send({ token }).expect(201);

        expect(googleVerifyMock).toHaveBeenCalledWith({
          idToken: token,
          audience: 'google-client-id',
        });
      });
    });
  });

  describe('POST /api/oauth/sign-in/common/google | Default workspace of an invitee completing signup', () => {
    beforeEach(() => {
      jest
        .spyOn(configService, 'get')
        .mockImplementation((key: string) =>
          key === 'SSO_GOOGLE_OAUTH2_CLIENT_ID' ? 'google-client-id' : process.env[key]
        );
    });

    // The invitee has a workspace of their own, has not set up the account, and signs up through an invite with SSO
    const signUpThroughInvite = async (key: string, ownStatus?: 'invited' | 'archived') => {
      const email = `${key}@tooljet.io`;
      const { user, organization: own } = await createUser(app, {
        email,
        status: 'invited',
        invitationToken: uuidv4(),
      });
      const { user: other } = await createUser(app, { email: `${key}-other@tooljet.io` });
      const { organization: target } = await createUser(app, { email: `${key}-admin@tooljet.io` });
      await orgUserRepository.insert({
        userId: other.id,
        organizationId: own.id,
        status: 'archived',
        role: 'all_users',
      });
      const ownMembership = { userId: user.id, organizationId: own.id };
      if (ownStatus) await orgUserRepository.update(ownMembership, { status: ownStatus });
      else await orgUserRepository.delete(ownMembership);
      const invitationToken = uuidv4();
      await orgUserRepository.insert({
        userId: user.id,
        organizationId: target.id,
        invitationToken,
        status: 'invited',
        role: 'all_users',
      });
      jest.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockImplementation(() => ({
        getPayload: () => ({ sub: 'someSSOId', email, name: 'SSO User', email_verified: true, hd: 'tooljet.io' }),
      }));

      const signIn = await request(app.getHttpServer())
        .post('/api/oauth/sign-in/common/google')
        .send({ token, signupOrganizationId: target.id, invitationToken })
        .expect(201);
      await request(app.getHttpServer())
        .post('/api/onboarding/accept-invite')
        .send({ token: invitationToken })
        .set('Cookie', signIn.headers['set-cookie'])
        .expect(201);

      const statusOf = async (userId: string, organizationId: string) =>
        (await orgUserRepository.findOneBy({ userId, organizationId }))?.status;
      return {
        invited: await statusOf(user.id, target.id),
        own: await statusOf(user.id, own.id),
        other: await statusOf(other.id, own.id),
      };
    };

    it("should activate the invitee's membership and leave other members alone", async () => {
      const statuses = await signUpThroughInvite('sso-default-ws', 'invited');

      expect(statuses).toEqual({ invited: 'active', own: 'active', other: 'archived' });
    });

    it('should keep the invitee archived in their default workspace', async () => {
      const statuses = await signUpThroughInvite('sso-default-ws-archived', 'archived');

      expect(statuses).toEqual({ invited: 'active', own: 'archived', other: 'archived' });
    });

    it('should leave other members alone when the invitee has left their default workspace', async () => {
      const statuses = await signUpThroughInvite('sso-default-ws-left');

      expect(statuses).toEqual({ invited: 'active', own: undefined, other: 'archived' });
    });
  });
});
