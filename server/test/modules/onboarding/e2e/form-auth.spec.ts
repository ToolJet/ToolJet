import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { Organization } from 'src/entities/organization.entity';
import { OrganizationUser } from 'src/entities/organization_user.entity';
import { User } from 'src/entities/user.entity';
import { v4 as uuidv4 } from 'uuid';
import { ConfigService } from '@nestjs/config';
import { initTestApp, createUser, login, getEntityRepository, closeTestApp, updateEntity } from 'test-helper';
import { Repository } from 'typeorm';

/**
 * @group platform
 */
describe('OnboardingController', () => {
  let app: INestApplication;
  let userRepository: Repository<User>;
  let orgUserRepository: Repository<OrganizationUser>;
  let configService: ConfigService;

  beforeAll(async () => {
    ({ app } = await initTestApp());
    configService = app.get(ConfigService);
    userRepository = getEntityRepository(User);
    orgUserRepository = getEntityRepository(OrganizationUser);
  });

  beforeEach(async () => {
    jest.spyOn(configService, 'get').mockImplementation((key: string) => {
      switch (key) {
        case 'DISABLE_MULTI_WORKSPACE':
          return 'false';
        default:
          return process.env[key];
      }
    });
  });

  afterEach(() => {
    jest.resetAllMocks();
    jest.clearAllMocks();
  });

  describe('POST /api/onboarding/setup-super-admin | Setup super admin', () => {
    it('should reject signup when no super admin exists', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/onboarding/signup')
        .send({ email: 'admin@tooljet.com', name: 'Admin', password: 'password' });

      expect(response.statusCode).toBe(403);
    });

    it('should setup super admin through /setup-super-admin', async () => {
      const response = await request(app.getHttpServer()).post('/api/onboarding/setup-super-admin').send({
        email: 'firstuser@tooljet.com',
        name: 'First Admin',
        password: 'password',
        workspace: 'tooljet',
        workspaceName: 'tooljet',
      });
      expect(response.statusCode).toBe(201);

      const user = await userRepository.findOneOrFail({
        where: { email: 'firstuser@tooljet.com' },
      });
      expect(user.status).toBe('active');
    });
  });

  describe('POST /api/organization-users | Invite user', () => {
    let adminUser: User;
    let adminOrg: Organization;
    let loggedAdmin: any;

    beforeEach(async () => {
      const { user, organization } = await createUser(app, {
        firstName: 'admin',
        lastName: 'admin',
        email: 'admin@tooljet.com',
        status: 'active',
      });
      adminUser = user;
      adminOrg = organization;
      loggedAdmin = await login(app, adminUser.email);
    });

    it('should invite a new user to the workspace', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/organization-users')
        .send({ email: 'org_user@tooljet.com', firstName: 'test', lastName: 'test', role: 'end-user' })
        .set('tj-workspace-id', adminUser.defaultOrganizationId)
        .set('Cookie', loggedAdmin.tokenCookie);
      expect(response.status).toBe(201);

      const user = await userRepository.findOneOrFail({
        where: { email: 'org_user@tooljet.com' },
      });
      expect(user.firstName).toEqual('test');
      expect(user.lastName).toEqual('test');

      const orgUser = await orgUserRepository.findOneOrFail({
        where: { userId: user.id, organizationId: adminOrg.id },
      });
      expect(orgUser).toBeDefined();
    });

    it('should invite an existing user to a different workspace', async () => {
      // Create another user in a separate workspace
      const { user: otherUser } = await createUser(app, {
        firstName: 'Other',
        lastName: 'User',
        email: 'other@tooljet.com',
        status: 'active',
      });

      // Invite the other user to admin's workspace
      const response = await request(app.getHttpServer())
        .post('/api/organization-users')
        .send({ email: 'other@tooljet.com', role: 'end-user' })
        .set('tj-workspace-id', adminUser.defaultOrganizationId)
        .set('Cookie', loggedAdmin.tokenCookie);
      expect(response.status).toBe(201);

      // Verify the user now has an org-user record in admin's workspace
      const orgUser = await orgUserRepository.findOneOrFail({
        where: { userId: otherUser.id, organizationId: adminOrg.id },
      });
      expect(orgUser).toBeDefined();
    });

    it('should verify organization invite token for cross-workspace invite', async () => {
      // Create another user in a separate workspace
      await createUser(app, {
        firstName: 'Other',
        lastName: 'User',
        email: 'other@tooljet.com',
        status: 'active',
      });

      // Invite the other user to admin's workspace
      await request(app.getHttpServer())
        .post('/api/organization-users')
        .send({ email: 'other@tooljet.com', role: 'end-user' })
        .set('tj-workspace-id', adminUser.defaultOrganizationId)
        .set('Cookie', loggedAdmin.tokenCookie)
        .expect(201);

      // Find the org invite token
      const otherUser = await userRepository.findOneOrFail({ where: { email: 'other@tooljet.com' } });
      const { invitationToken } = await orgUserRepository.findOneOrFail({
        where: { userId: otherUser.id, organizationId: adminOrg.id },
      });

      const response = await request(app.getHttpServer()).get(
        `/api/onboarding/verify-organization-token?token=${invitationToken}`
      );
      expect(response.status).toBe(200);
      expect(response.body.email).toEqual('other@tooljet.com');
    });

    it('should accept a workspace invite', async () => {
      // Create another user in a separate workspace
      await createUser(app, {
        firstName: 'Other',
        lastName: 'User',
        email: 'other@tooljet.com',
        status: 'active',
      });

      // Invite the other user
      await request(app.getHttpServer())
        .post('/api/organization-users')
        .send({ email: 'other@tooljet.com', role: 'end-user' })
        .set('tj-workspace-id', adminUser.defaultOrganizationId)
        .set('Cookie', loggedAdmin.tokenCookie)
        .expect(201);

      // Get the invitation token
      const otherUser = await userRepository.findOneOrFail({ where: { email: 'other@tooljet.com' } });
      const { invitationToken } = await orgUserRepository.findOneOrFail({
        where: { userId: otherUser.id, organizationId: adminOrg.id },
      });

      // Accept the invite | requires the invited user to be authenticated
      const loggedOther = await login(app, otherUser.email);
      await request(app.getHttpServer())
        .post('/api/onboarding/accept-invite')
        .send({ token: invitationToken })
        .set('Cookie', loggedOther.tokenCookie)
        .expect(201);

      // Verify the org user is now active
      const orgUser = await orgUserRepository.findOneOrFail({
        where: { userId: otherUser.id, organizationId: adminOrg.id },
      });
      expect(orgUser.status).toBe('active');
    });

    it('should reject accepting a workspace invite when the logged-in caller is not the invitee (GHSA-392x)', async () => {
      // Create the invited (victim) user
      await createUser(app, {
        firstName: 'Other',
        lastName: 'User',
        email: 'other@tooljet.com',
        status: 'active',
      });

      // Invite the victim
      await request(app.getHttpServer())
        .post('/api/organization-users')
        .send({ email: 'other@tooljet.com', role: 'end-user' })
        .set('tj-workspace-id', adminUser.defaultOrganizationId)
        .set('Cookie', loggedAdmin.tokenCookie)
        .expect(201);

      const otherUser = await userRepository.findOneOrFail({ where: { email: 'other@tooljet.com' } });
      const { invitationToken } = await orgUserRepository.findOneOrFail({
        where: { userId: otherUser.id, organizationId: adminOrg.id },
      });

      // A different, unrelated logged-in user (the attacker) tries to accept the victim's invite
      const { user: attacker } = await createUser(app, {
        firstName: 'Attacker',
        lastName: 'User',
        email: 'attacker@tooljet.com',
        status: 'active',
      });
      const loggedAttacker = await login(app, attacker.email);

      const response = await request(app.getHttpServer())
        .post('/api/onboarding/accept-invite')
        .send({ token: invitationToken })
        .set('Cookie', loggedAttacker.tokenCookie);

      expect(response.status).toBe(406);
      expect(response.headers['set-cookie']).toBeUndefined();

      // No session was minted for the victim, and the invite is untouched
      const orgUser = await orgUserRepository.findOneOrFail({
        where: { userId: otherUser.id, organizationId: adminOrg.id },
      });
      expect(orgUser.status).toBe('invited');
    });
  });

  describe('Signup and invite interaction', () => {
    it('should not allow signup for an already-invited user (source: invite)', async () => {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { user, organization } = await createUser(app, {
        firstName: 'admin',
        lastName: 'admin',
        email: 'admin@tooljet.com',
        status: 'active',
      });
      const loggedAdmin = await login(app, user.email);

      // Invite a user
      await request(app.getHttpServer())
        .post('/api/organization-users')
        .send({ email: 'invited@tooljet.com', firstName: 'Invited', lastName: 'User', role: 'end-user' })
        .set('tj-workspace-id', user.defaultOrganizationId)
        .set('Cookie', loggedAdmin.tokenCookie)
        .expect(201);

      // Attempting to signup the same user should fail
      const response = await request(app.getHttpServer())
        .post('/api/onboarding/signup')
        .send({ email: 'invited@tooljet.com', name: 'Invited User', password: 'password' });
      expect(response.statusCode).toBe(406);
    });
  });

  describe('POST /api/onboarding/signup | Existing SSO-provisioned user, workspace-level signup (GHSA-7fgx)', () => {
    it('does not set a password or auto-login when an SSO-provisioned user is impersonated via workspace signup', async () => {
      // Existing user, active elsewhere, but SSO-provisioned — no local password
      const { user: victim } = await createUser(app, {
        firstName: 'Victim',
        lastName: 'User',
        email: 'sso-victim@tooljet.com',
        status: 'active',
      });
      await updateEntity(User, victim.id, { password: null });

      // A separate workspace that allows signup
      const { organization: targetOrg } = await createUser(app, {
        firstName: 'org-b',
        lastName: 'owner',
        email: 'org-b-owner@tooljet.com',
        status: 'active',
        enableSignUp: true,
      });

      const response = await request(app.getHttpServer()).post('/api/onboarding/signup').send({
        email: 'sso-victim@tooljet.com',
        name: 'Attacker Chosen Name',
        password: 'attacker-chosen-password',
        organizationId: targetOrg.id,
      });

      expect(response.headers['set-cookie']).toBeUndefined();

      const victimAfter = await userRepository.findOneOrFail({ where: { email: 'sso-victim@tooljet.com' } });
      expect(victimAfter.password).toBeNull();

      const orgUser = await orgUserRepository.findOne({
        where: { userId: victimAfter.id, organizationId: targetOrg.id },
      });
      expect(orgUser?.status).not.toBe('active');
    });

    it('still instantly activates + logs in a self-hosted user who proves their existing password', async () => {
      const { user: existingUser } = await createUser(app, {
        firstName: 'Real',
        lastName: 'User',
        email: 'real-user@tooljet.com',
        status: 'active',
      });

      const { organization: targetOrg } = await createUser(app, {
        firstName: 'org-c',
        lastName: 'owner',
        email: 'org-c-owner@tooljet.com',
        status: 'active',
        enableSignUp: true,
      });

      const response = await request(app.getHttpServer()).post('/api/onboarding/signup').send({
        email: 'real-user@tooljet.com',
        name: 'Real User',
        password: 'password', // matches createUser's default seeded password
        organizationId: targetOrg.id,
      });

      expect(response.statusCode).toBe(201);
      expect(response.headers['set-cookie']).toBeDefined();

      const orgUser = await orgUserRepository.findOneOrFail({
        where: { userId: existingUser.id, organizationId: targetOrg.id },
      });
      expect(orgUser.status).toBe('active');
    });
  });

  describe('POST /api/onboarding/signup | Invited user, instance-level signup', () => {
    it('does not set credentials on an invited account, and the invitee can still activate with their own password', async () => {
      // Oldest workspace = the instance default workspace
      await createUser(app, { email: 'default-ws-owner@tooljet.com', status: 'active' });

      // The invitee is invited into a different workspace
      const { user: admin } = await createUser(app, { email: 'invite-admin@tooljet.com', status: 'active' });
      const loggedAdmin = await login(app, admin.email);
      await request(app.getHttpServer())
        .post('/api/organization-users')
        .send({ email: 'invitee@tooljet.com', firstName: 'Invitee', lastName: 'User', role: 'end-user' })
        .set('tj-workspace-id', admin.defaultOrganizationId)
        .set('Cookie', loggedAdmin.tokenCookie)
        .expect(201);

      // Unauthenticated signup with the invitee's email must not touch the invited account
      const response = await request(app.getHttpServer()).post('/api/onboarding/signup').send({
        email: 'invitee@tooljet.com',
        name: 'Attacker Chosen Name',
        password: 'attacker-chosen-password',
      });
      expect(response.headers['set-cookie']).toBeUndefined();

      const invitee = await userRepository.findOneOrFail({ where: { email: 'invitee@tooljet.com' } });
      expect(invitee).toMatchObject({
        password: null,
        source: 'invite',
        status: 'invited',
        firstName: 'Invitee',
        defaultOrganizationId: admin.defaultOrganizationId,
      });
      expect(invitee.invitationToken).not.toBeNull();

      // The invite page still asks the invitee for a password, and their own password is the one that sticks
      const { invitationToken: organizationToken } = await orgUserRepository.findOneOrFail({
        where: { userId: invitee.id, organizationId: admin.defaultOrganizationId },
      });
      const verify = await request(app.getHttpServer())
        .get('/api/onboarding/verify-invite-token')
        .query({ token: invitee.invitationToken, organizationToken });
      expect(verify.body.onboarding_details.password).toBe(true);

      await request(app.getHttpServer())
        .post('/api/onboarding/setup-account-from-token')
        .send({ token: invitee.invitationToken, organizationToken, password: 'invitee-own-password' })
        .expect(201);

      await request(app.getHttpServer())
        .post('/api/authenticate')
        .send({ email: 'invitee@tooljet.com', password: 'invitee-own-password' })
        .expect(201);
      const attackerLogin = await request(app.getHttpServer())
        .post('/api/authenticate')
        .send({ email: 'invitee@tooljet.com', password: 'attacker-chosen-password' });
      expect(attackerLogin.status).toBe(401);
    });
  });

  describe('POST /api/onboarding | Invites of archived workspace members', () => {
    const seedMembership = async (email: string, userStatus: 'active' | 'invited') => {
      const { organization } = await createUser(app, { email: `admin-${email}`, status: 'active' });
      const { user } = await createUser(app, { email, status: userStatus });
      const token = uuidv4();
      const membership = await orgUserRepository.save(
        orgUserRepository.create({
          userId: user.id,
          organizationId: organization.id,
          invitationToken: token,
          status: 'archived',
          role: 'all_users',
        })
      );
      return { user, organization, token, membership };
    };
    const statusOf = async (id: string) => (await orgUserRepository.findOneByOrFail({ id })).status;

    it('should reject accept-invite and keep the member archived', async () => {
      const { user, token, membership } = await seedMembership('archived-accept@tooljet.com', 'active');
      const session = await login(app, user.email);

      const response = await request(app.getHttpServer())
        .post('/api/onboarding/accept-invite')
        .send({ token })
        .set('Cookie', session.tokenCookie);

      expect(response.status).toBe(400);
      expect(response.body.message).toBe('Invalid invitation link');
      expect(await statusOf(membership.id)).toBe('archived');
    });

    it('should reject accept-invite without a session', async () => {
      const { token, membership } = await seedMembership('archived-anonymous@tooljet.com', 'active');

      await request(app.getHttpServer()).post('/api/onboarding/accept-invite').send({ token }).expect(403);

      expect(await statusOf(membership.id)).toBe('archived');
    });

    it('should reject account setup with the workspace token of an archived membership', async () => {
      const { user, token, membership } = await seedMembership('archived-setup@tooljet.com', 'invited');
      const accountToken = uuidv4();
      await userRepository.update(user.id, { invitationToken: accountToken });

      await request(app.getHttpServer())
        .post('/api/onboarding/setup-account-from-token')
        .send({ token: accountToken, organizationToken: token, password: 'Password@123' })
        .expect(400);

      expect(await statusOf(membership.id)).toBe('archived');
      expect((await userRepository.findOneByOrFail({ id: user.id })).invitationToken).toBe(accountToken);
    });

    it('should reject account setup when the default workspace membership is archived', async () => {
      const { user } = await createUser(app, { email: 'archived-default@tooljet.com', status: 'invited' });
      const accountToken = uuidv4();
      await userRepository.update(user.id, { invitationToken: accountToken });
      await orgUserRepository.update({ userId: user.id }, { status: 'archived', invitationToken: null });

      await request(app.getHttpServer())
        .post('/api/onboarding/setup-account-from-token')
        .send({ token: accountToken, password: 'Password@123' })
        .expect(400);

      expect((await orgUserRepository.findOneByOrFail({ userId: user.id })).status).toBe('archived');
    });

    it('should set up the account through another invite without restoring the archived default membership', async () => {
      const { user, token, membership } = await seedMembership('archived-setup-other@tooljet.com', 'invited');
      const accountToken = uuidv4();
      await userRepository.update(user.id, { invitationToken: accountToken });
      await orgUserRepository.update({ userId: user.id }, { status: 'archived' });
      await orgUserRepository.update(membership.id, { status: 'invited' });

      await request(app.getHttpServer())
        .post('/api/onboarding/setup-account-from-token')
        .send({ token: accountToken, organizationToken: token, password: 'Password@123' })
        .expect(201);

      expect(await statusOf(membership.id)).toBe('active');
      const others = await orgUserRepository.findBy({ userId: user.id, organizationId: user.defaultOrganizationId });
      expect(others.map((ou) => ou.status)).toEqual(['archived']);
    });

    it('should reject account setup when the account is archived', async () => {
      const { user } = await createUser(app, { email: 'archived-account@tooljet.com', status: 'invited' });
      const accountToken = uuidv4();
      await userRepository.update(user.id, { invitationToken: accountToken, status: 'archived' });

      await request(app.getHttpServer())
        .post('/api/onboarding/setup-account-from-token')
        .send({ token: accountToken, password: 'Password@123' })
        .expect(400);

      expect((await userRepository.findOneByOrFail({ id: user.id })).status).toBe('archived');
    });

    it('should reject account activation with the workspace token of an archived membership', async () => {
      const { user, token, membership } = await seedMembership('archived-activate@tooljet.com', 'invited');

      await request(app.getHttpServer())
        .post('/api/onboarding/activate-account-with-token')
        .send({ email: user.email, password: 'Password@123', organizationToken: token })
        .expect(400);

      expect(await statusOf(membership.id)).toBe('archived');
    });

    it('should keep an archived default workspace membership archived when activating through another invite', async () => {
      const { user, token, membership } = await seedMembership('archived-other@tooljet.com', 'invited');
      await orgUserRepository.update(membership.id, { status: 'invited' });
      const archived = await orgUserRepository.findOneByOrFail({
        userId: user.id,
        organizationId: user.defaultOrganizationId,
      });
      await orgUserRepository.update(archived.id, { status: 'archived' });

      await request(app.getHttpServer())
        .post('/api/onboarding/activate-account-with-token')
        .send({ email: user.email, password: 'Password@123', organizationToken: token })
        .expect(201);

      expect(await statusOf(archived.id)).toBe('archived');
    });
  });

  describe('POST /api/onboarding/activate-account-with-token | Invite token handling', () => {
    it('should preserve org-user invitationToken when invited org equals default org', async () => {
      const { user: admin, organization: orgA } = await createUser(app, {
        email: 'admin-token-preserve@tooljet.com',
        status: 'active',
      });
      const adminSession = await login(app, admin.email);

      await request(app.getHttpServer())
        .post('/api/organization-users')
        .send({ email: 'invited-token-preserve@tooljet.com', firstName: 'Token', lastName: 'Test', role: 'end-user' })
        .set('tj-workspace-id', admin.defaultOrganizationId)
        .set('Cookie', adminSession.tokenCookie)
        .expect(201);

      const invitedUserRecord = await userRepository.findOneOrFail({
        where: { email: 'invited-token-preserve@tooljet.com' },
      });
      const orgUserBefore = await orgUserRepository.findOneOrFail({
        where: { userId: invitedUserRecord.id, organizationId: orgA.id },
      });
      const orgInviteToken = orgUserBefore.invitationToken;
      expect(orgInviteToken).not.toBeNull();

      await request(app.getHttpServer())
        .post('/api/onboarding/activate-account-with-token')
        .send({
          email: 'invited-token-preserve@tooljet.com',
          password: 'Password@123',
          organizationToken: orgInviteToken,
        })
        .expect(201);

      const orgUserAfter = await orgUserRepository.findOneOrFail({
        where: { userId: invitedUserRecord.id, organizationId: orgA.id },
      });
      expect(orgUserAfter.invitationToken).toBe(orgInviteToken);

      // verify-organization-token is what the accept-invite page calls after redirect
      const verifyResponse = await request(app.getHttpServer()).get(
        `/api/onboarding/verify-organization-token?token=${orgInviteToken}`
      );
      expect(verifyResponse.status).toBe(200);
      expect(verifyResponse.body.email).toBe('invited-token-preserve@tooljet.com');
    });

    it('should activate default-org user and preserve invited-org token when orgs differ', async () => {
      const { organization: orgA } = await createUser(app, {
        email: 'orgA-admin-crossorg@tooljet.com',
        status: 'active',
      });

      const { user: crossUser } = await createUser(app, {
        email: 'cross-org-user@tooljet.com',
        status: 'invited',
        organization: orgA,
      });

      const { organization: orgB } = await createUser(app, {
        email: 'orgB-admin-crossorg@tooljet.com',
        status: 'active',
      });

      // Direct seed: simulates super-admin inviting crossUser to a different org than their defaultOrg
      const orgBInviteToken = uuidv4();
      await orgUserRepository.save(
        orgUserRepository.create({
          user: crossUser,
          organization: orgB,
          invitationToken: orgBInviteToken,
          status: 'invited',
          role: 'all_users',
          createdAt: new Date(),
          updatedAt: new Date(),
        })
      );

      await request(app.getHttpServer())
        .post('/api/onboarding/activate-account-with-token')
        .send({
          email: 'cross-org-user@tooljet.com',
          password: 'Password@123',
          organizationToken: orgBInviteToken,
        })
        .expect(201);

      const orgAUserAfter = await orgUserRepository.findOneOrFail({
        where: { userId: crossUser.id, organizationId: orgA.id },
      });
      expect(orgAUserAfter.status).toBe('active');
      expect(orgAUserAfter.invitationToken).toBeNull();

      const orgBUserAfter = await orgUserRepository.findOneOrFail({
        where: { userId: crossUser.id, organizationId: orgB.id },
      });
      expect(orgBUserAfter.invitationToken).toBe(orgBInviteToken);
    });
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60000);
});
