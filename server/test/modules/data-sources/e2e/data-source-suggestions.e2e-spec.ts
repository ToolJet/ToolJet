import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import {
  initTestApp,
  closeTestApp,
  createAdmin,
  createEndUser,
  getEntityRepository,
  countEntities,
  uniqueEmail,
} from 'test-helper';
import { DataSourceSuggestion } from 'src/entities/data_source_suggestion.entity';

/** @group platform */
describe('SuggestionsController', () => {
  let nestApp: INestApplication;
  let originalEdition: string | undefined;

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
    originalEdition = process.env.TOOLJET_EDITION;
  });

  afterEach(() => {
    jest.resetAllMocks();
    process.env.TOOLJET_EDITION = originalEdition;
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60_000);

  // These specs live in `test/` (CE tree) on purpose: the feature itself is Cloud-only, but its
  // code has no EE split, so there is nothing edition-specific to exercise via `server/ee`.
  // `getTooljetEdition()` reads `process.env.TOOLJET_EDITION` fresh on every call, so flipping it
  // for the duration of a request is enough to reach the Cloud branch without reloading AppModule.
  const asCloud = async (fn: () => Promise<void>): Promise<void> => {
    process.env.TOOLJET_EDITION = 'cloud';
    try {
      await fn();
    } finally {
      process.env.TOOLJET_EDITION = originalEdition;
    }
  };

  describe('POST /api/data-sources/suggestions | Submit a data source suggestion', () => {
    it('should save the trimmed text with the caller email and workspace id, instance id null', async () => {
      await asCloud(async () => {
        const admin = await createAdmin(nestApp, uniqueEmail('admin'));

        const response = await request(nestApp.getHttpServer())
          .post('/api/data-sources/suggestions')
          .set('tj-workspace-id', admin.workspace.id)
          .set('Cookie', admin.cookie)
          .send({ suggestion_text: '  Please add Snowflake  ' });

        expect(response.statusCode).toBe(201);
        expect(response.body).toEqual({});

        const rows = await getEntityRepository(DataSourceSuggestion).find({ where: { email: admin.user.email } });
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
          suggestionText: 'Please add Snowflake',
          email: admin.user.email,
          organizationId: admin.workspace.id,
          instanceId: null,
        });
      });
    });

    it('should ignore a body email, organization_id and instance_id and keep the session values', async () => {
      await asCloud(async () => {
        const admin = await createAdmin(nestApp, uniqueEmail('admin'));

        const response = await request(nestApp.getHttpServer())
          .post('/api/data-sources/suggestions')
          .set('tj-workspace-id', admin.workspace.id)
          .set('Cookie', admin.cookie)
          .send({
            suggestion_text: 'Add BigQuery',
            email: 'attacker@example.com',
            organization_id: '00000000-0000-0000-0000-000000000099',
            instance_id: '00000000-0000-0000-0000-000000000099',
          });

        expect(response.statusCode).toBe(201);

        const row = await getEntityRepository(DataSourceSuggestion).findOne({
          where: { suggestionText: 'Add BigQuery' },
        });
        expect(row).toMatchObject({
          email: admin.user.email,
          organizationId: admin.workspace.id,
          instanceId: null,
        });
      });
    });

    it.each([
      ['blank', '   '],
      ['over 500 characters', 'a'.repeat(501)],
      ['containing a NUL character', 'bad\u0000text'],
    ])('should reject %s suggestion_text with 400 and create no row', async (_label, suggestion_text) => {
      await asCloud(async () => {
        const admin = await createAdmin(nestApp, uniqueEmail('admin'));
        const before = await countEntities(DataSourceSuggestion);

        const response = await request(nestApp.getHttpServer())
          .post('/api/data-sources/suggestions')
          .set('tj-workspace-id', admin.workspace.id)
          .set('Cookie', admin.cookie)
          .send({ suggestion_text });

        expect(response.statusCode).toBe(400);
        expect(await countEntities(DataSourceSuggestion)).toBe(before);
      });
    });

    it('should reject an end user without data source create permission with 403', async () => {
      await asCloud(async () => {
        const endUser = await createEndUser(nestApp, uniqueEmail('enduser'));

        const response = await request(nestApp.getHttpServer())
          .post('/api/data-sources/suggestions')
          .set('tj-workspace-id', endUser.workspace.id)
          .set('Cookie', endUser.cookie)
          .send({ suggestion_text: 'Add Snowflake' });

        expect(response.statusCode).toBe(403);
      });
    });

    it('should reject an unauthenticated caller with 401', async () => {
      const response = await request(nestApp.getHttpServer())
        .post('/api/data-sources/suggestions')
        .send({ suggestion_text: 'Add Snowflake' });

      expect(response.statusCode).toBe(401);
    });

    it('should rate-limit a user to 20 per hour while another user is unaffected', async () => {
      await asCloud(async () => {
        const admin = await createAdmin(nestApp, uniqueEmail('admin'));
        const other = await createAdmin(nestApp, uniqueEmail('other'));

        for (let i = 0; i < 20; i++) {
          const ok = await request(nestApp.getHttpServer())
            .post('/api/data-sources/suggestions')
            .set('tj-workspace-id', admin.workspace.id)
            .set('Cookie', admin.cookie)
            .send({ suggestion_text: `suggestion ${i}` });
          expect(ok.statusCode).toBe(201);
        }

        const limited = await request(nestApp.getHttpServer())
          .post('/api/data-sources/suggestions')
          .set('tj-workspace-id', admin.workspace.id)
          .set('Cookie', admin.cookie)
          .send({ suggestion_text: 'one too many' });
        expect(limited.statusCode).toBe(429);

        const otherStillWorks = await request(nestApp.getHttpServer())
          .post('/api/data-sources/suggestions')
          .set('tj-workspace-id', other.workspace.id)
          .set('Cookie', other.cookie)
          .send({ suggestion_text: 'different user' });
        expect(otherStillWorks.statusCode).toBe(201);
      });
    }, 60_000);
  });
});
