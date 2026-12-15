import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { AppVersion } from '@entities/app_version.entity';
import { APP_ICON_COLORS } from '@modules/apps/constants';
import {
  initTestApp,
  closeTestApp,
  createAdmin,
  ensureAppEnvironments,
  findEntityOrFail,
  saveEntity,
  seedDashboardApp,
} from 'test-helper';

/** @group platform */
describe('App icon colour', () => {
  let nestApp: INestApplication;

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60_000);

  const asAdmin = (admin: Awaited<ReturnType<typeof createAdmin>>) => (req: request.Test) =>
    req.set('Cookie', admin.cookie).set('tj-workspace-id', admin.workspace.id);

  const listApps = (admin: Awaited<ReturnType<typeof createAdmin>>) =>
    asAdmin(admin)(request(nestApp.getHttpServer()).get('/api/v2/apps').query({ type: 'front-end' }));

  describe('POST /api/apps | Create', () => {
    it('should rotate through the palette when no colour is given', async () => {
      const admin = await createAdmin(nestApp, 'icon-color-rotate@tooljet.io');
      await ensureAppEnvironments(nestApp, admin.workspace.id);
      const colors: string[] = [];
      for (const name of ['One', 'Two', 'Three']) {
        const res = await asAdmin(admin)(
          request(nestApp.getHttpServer()).post('/api/apps').send({ name, type: 'front-end' })
        );
        expect(res.statusCode).toBe(201);
        colors.push(res.body.icon_color);
      }
      colors.forEach((color) => expect(APP_ICON_COLORS).toContain(color));
      // The response is not the proof: the dashboard reads the stored value.
      const stored = (await listApps(admin)).body.items.map((item: { name: string; icon_color: string }) => [
        item.name,
        item.icon_color,
      ]);
      expect(Object.fromEntries(stored)).toEqual({ One: colors[0], Two: colors[1], Three: colors[2] });
      const first = APP_ICON_COLORS.indexOf(colors[0] as (typeof APP_ICON_COLORS)[number]);
      expect(colors).toEqual([0, 1, 2].map((i) => APP_ICON_COLORS[(first + i) % APP_ICON_COLORS.length]));
    });

    it('should keep the colour the caller picked', async () => {
      const admin = await createAdmin(nestApp, 'icon-color-picked@tooljet.io');
      await ensureAppEnvironments(nestApp, admin.workspace.id);
      const res = await asAdmin(admin)(
        request(nestApp.getHttpServer())
          .post('/api/apps')
          .send({ name: 'Picked', type: 'front-end', icon_color: 'red' })
      );
      expect(res.statusCode).toBe(201);
      expect(res.body.icon_color).toBe('red');
    });

    it('should reject a colour outside the palette with 400', async () => {
      const admin = await createAdmin(nestApp, 'icon-color-bad-create@tooljet.io');
      const res = await asAdmin(admin)(
        request(nestApp.getHttpServer())
          .post('/api/apps')
          .send({ name: 'Bad', type: 'front-end', icon_color: '#C1A1FC' })
      );
      expect(res.statusCode).toBe(400);
    });
  });

  describe('PUT /api/apps/:id/icons | Update', () => {
    it('should save the colour and show it on the dashboard list', async () => {
      const admin = await createAdmin(nestApp, 'icon-color-update@tooljet.io');
      const { app } = await seedDashboardApp(nestApp, { user: admin.user, name: 'Recolour' });

      await asAdmin(admin)(
        request(nestApp.getHttpServer()).put(`/api/apps/${app.id}/icons`).send({ icon: 'blocks', icon_color: 'blue' })
      ).expect(200);

      const res = await listApps(admin);
      expect(res.body.items).toEqual([expect.objectContaining({ id: app.id, icon: 'blocks', icon_color: 'blue' })]);
    });

    it('should leave the colour alone when only the icon changes', async () => {
      const admin = await createAdmin(nestApp, 'icon-color-icon-only@tooljet.io');
      const { app } = await seedDashboardApp(nestApp, { user: admin.user, name: 'Keep colour' });
      await asAdmin(admin)(
        request(nestApp.getHttpServer()).put(`/api/apps/${app.id}/icons`).send({ icon_color: 'pink' })
      ).expect(200);

      await asAdmin(admin)(
        request(nestApp.getHttpServer()).put(`/api/apps/${app.id}/icons`).send({ icon: 'globe' })
      ).expect(200);

      const res = await listApps(admin);
      expect(res.body.items[0]).toMatchObject({ icon: 'globe', icon_color: 'pink' });
    });

    it('should reject a colour outside the palette with 400', async () => {
      const admin = await createAdmin(nestApp, 'icon-color-bad-update@tooljet.io');
      const { app } = await seedDashboardApp(nestApp, { user: admin.user, name: 'Nope' });
      const res = await asAdmin(admin)(
        request(nestApp.getHttpServer()).put(`/api/apps/${app.id}/icons`).send({ icon_color: 'magenta' })
      );
      expect(res.statusCode).toBe(400);
    });
  });

  describe('app_versions triggers', () => {
    it("should copy the draft's colour to the app's other version rows", async () => {
      const admin = await createAdmin(nestApp, 'icon-color-trigger@tooljet.io');
      const { app, version: draft } = await seedDashboardApp(nestApp, { user: admin.user, name: 'Fan out' });
      const sibling = await saveEntity(AppVersion, {
        ...draft,
        id: undefined,
        name: 'v2',
        status: 'PUBLISHED',
      } as unknown as AppVersion);

      await asAdmin(admin)(
        request(nestApp.getHttpServer()).put(`/api/apps/${app.id}/icons`).send({ icon_color: 'green' })
      ).expect(200);

      expect((await findEntityOrFail(AppVersion, { id: sibling.id })).iconColor).toBe('green');
    });
  });
});
