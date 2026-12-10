import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { createUser, initTestApp, closeTestApp, login, findEntityOrFail } from 'test-helper';
import { User } from 'src/entities/user.entity';
import { File } from '@entities/file.entity';
import { readFile } from 'node:fs/promises';
import * as path from 'path';

/** @group platform */
describe('UsersController', () => {
  let app: INestApplication;

  beforeAll(async () => {
    ({ app } = await initTestApp());
  });

  afterEach(() => {
    jest.resetAllMocks();
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60000);

  describe('PATCH /api/profile/password | Change password', () => {
    it('should allow users to update their password', async () => {
      const userData = await createUser(app, { email: 'admin@tooljet.io' });
      const { user } = userData;

      const oldPassword = user.password;

      const loggedUser = await login(app);
      userData['tokenCookie'] = loggedUser.tokenCookie;

      const response = await request(app.getHttpServer())
        .patch('/api/profile/password')
        .set('tj-workspace-id', user.defaultOrganizationId)
        .set('Cookie', userData['tokenCookie'])
        .send({ currentPassword: 'password', newPassword: 'new password' });

      expect(response.statusCode).toBe(200);
      const updatedUser = await findEntityOrFail(User, { email: user.email } as any);
      expect(updatedUser.password).not.toEqual(oldPassword);
    });

    it('should not allow users to update their password if entered current password is wrong', async () => {
      const userData = await createUser(app, { email: 'admin@tooljet.io' });
      const { user } = userData;

      const oldPassword = user.password;

      const loggedUser = await login(app);
      userData['tokenCookie'] = loggedUser.tokenCookie;

      const response = await request(app.getHttpServer())
        .patch('/api/profile/password')
        .set('tj-workspace-id', user.defaultOrganizationId)
        .set('Cookie', userData['tokenCookie'])
        .send({
          currentPassword: 'wrong password',
          newPassword: 'new password',
        });

      expect(response.statusCode).toBe(403);

      const updatedUser = await findEntityOrFail(User, { email: user.email } as any);
      expect(updatedUser.password).toEqual(oldPassword);
    });
  });

  describe('PATCH /api/profile | Update profile', () => {
    it('should allow users to update their firstName and lastName', async () => {
      const userData = await createUser(app, { email: 'admin@tooljet.io' });
      const { user } = userData;

      const [firstName, lastName] = ['Daenerys', 'Targaryen'];

      const loggedUser = await login(app);
      userData['tokenCookie'] = loggedUser.tokenCookie;

      const response = await request(app.getHttpServer())
        .patch('/api/profile')
        .set('tj-workspace-id', user.defaultOrganizationId)
        .set('Cookie', userData['tokenCookie'])
        .send({ first_name: firstName, last_name: lastName });

      expect(response.statusCode).toBe(200);

      const updatedUser = await findEntityOrFail(User, { email: user.email } as any);
      expect(updatedUser).toMatchObject({
        firstName,
        lastName,
      });
    });
  });

  describe('PATCH /api/profile/avatar | Update avatar', () => {
    it('should normalize a new avatar and keep it if a later upload is rejected', async () => {
      const userData = await createUser(app, { email: 'admin@tooljet.io' });

      const { user } = userData;
      const filePath = path.join(__dirname, '../__mocks__/avatar.png');
      const marker = Buffer.from('inert upload marker');
      const upload = Buffer.concat([await readFile(filePath), marker]);

      const loggedUser = await login(app);
      userData['tokenCookie'] = loggedUser.tokenCookie;

      const response = await request(app.getHttpServer())
        .patch('/api/profile/avatar')
        .set('tj-workspace-id', user.defaultOrganizationId)
        .set('Cookie', userData['tokenCookie'])
        .attach('file', upload, 'portrait.profile.png');

      expect(response.statusCode).toBe(200);
      const stored = await findEntityOrFail(File, { id: response.body.id });
      expect(stored.filename).toMatch(/^[a-f0-9-]{36}\.png$/);
      expect(response.body).toEqual({ id: stored.id, filename: stored.filename });
      expect((stored.data as Buffer).includes(marker)).toBe(false);

      await request(app.getHttpServer())
        .get(`/api/files/${stored.id}`)
        .set('tj-workspace-id', user.defaultOrganizationId)
        .set('Cookie', loggedUser.tokenCookie)
        .expect('Content-Type', 'image/png')
        .expect('X-Content-Type-Options', 'nosniff')
        .expect(200);

      await request(app.getHttpServer())
        .patch('/api/profile/avatar')
        .set('tj-workspace-id', user.defaultOrganizationId)
        .set('Cookie', loggedUser.tokenCookie)
        .attach('file', upload, 'portrait.jpg')
        .expect(400)
        .expect(({ body }) => expect(body).toMatchObject({ code: 'AVATAR_FORMAT_MISMATCH' }));

      const updatedUser = await findEntityOrFail(User, { id: user.id });
      expect(updatedUser.avatarId).toBe(stored.id);
    });

    it('should reject multipart avatars larger than 2 MiB', async () => {
      const { user } = await createUser(app, { email: 'oversize-avatar@tooljet.io' });
      const { tokenCookie } = await login(app, user.email);

      await request(app.getHttpServer())
        .patch('/api/profile/avatar')
        .set('tj-workspace-id', user.defaultOrganizationId)
        .set('Cookie', tokenCookie)
        .attach('file', Buffer.alloc(2 * 1024 * 1024 + 1), 'portrait.png')
        .expect(413);
    });

    it('should reject .exe file upload', async () => {
      const userData = await createUser(app, { email: 'admin@tooljet.io' });
      const { user } = userData;
      const filePath = path.join(__dirname, '../__mocks__/fake.exe');

      const loggedUser = await login(app);
      userData['tokenCookie'] = loggedUser.tokenCookie;

      const response = await request(app.getHttpServer())
        .patch('/api/profile/avatar')
        .set('tj-workspace-id', user.defaultOrganizationId)
        .set('Cookie', userData['tokenCookie'])
        .attach('file', filePath, { contentType: 'application/octet-stream' });

      expect(response.statusCode).toBe(400);
    });

    it('should reject file with spoofed image extension but exe content', async () => {
      const userData = await createUser(app, { email: 'admin@tooljet.io' });
      const { user } = userData;
      const filePath = path.join(__dirname, '../__mocks__/fake.exe');

      const loggedUser = await login(app);
      userData['tokenCookie'] = loggedUser.tokenCookie;

      const response = await request(app.getHttpServer())
        .patch('/api/profile/avatar')
        .set('tj-workspace-id', user.defaultOrganizationId)
        .set('Cookie', userData['tokenCookie'])
        .attach('file', filePath, { contentType: 'image/jpeg', filename: 'avatar.jpg' });

      expect(response.statusCode).toBe(400);
    });
  });
});
