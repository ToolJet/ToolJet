import * as request from 'supertest';
import * as http from 'http';
import { AddressInfo } from 'net';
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
import { Metadata } from 'src/entities/metadata.entity';
import { SuggestionsService } from 'src/modules/data-sources/suggestions/suggestions.service';

type CloudHit = { method: string; url: string; body: string };

// Local stand-in for ToolJet Cloud; `reply` decides each answer.
const startCloud = async (reply: (res: http.ServerResponse, hit: CloudHit) => void) => {
  const hits: CloudHit[] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const hit = { method: req.method, url: req.url, body };
      hits.push(hit);
      reply(res, hit);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/`;
  const stop = () => {
    server.closeAllConnections();
    return new Promise<void>((resolve) => server.close(() => resolve()));
  };
  return { hits, baseUrl, stop };
};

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

  describe('POST /api/data-sources/suggestions | Relay to Cloud from a self-hosted instance', () => {
    let instanceId: string;
    const originalCloudUrl = process.env.TOOLJET_CLOUD_API_URL;

    beforeAll(async () => {
      const repo = getEntityRepository(Metadata);
      const [existing] = await repo.find({ take: 1 });
      instanceId = (existing ?? (await repo.save(repo.create({ data: {} })))).id;
    });

    afterEach(() => {
      process.env.TOOLJET_CLOUD_API_URL = originalCloudUrl;
      jest.restoreAllMocks();
    });

    const submit = async (body: Record<string, unknown>) => {
      const admin = await createAdmin(nestApp, uniqueEmail('admin'));
      const response = await request(nestApp.getHttpServer())
        .post('/api/data-sources/suggestions')
        .set('tj-workspace-id', admin.workspace.id)
        .set('Cookie', admin.cookie)
        .send(body);
      return { admin, response };
    };

    it('should send exactly the text, instance id and session email once to the overridden base URL', async () => {
      const cloud = await startCloud((res) => res.writeHead(201).end());
      process.env.TOOLJET_CLOUD_API_URL = cloud.baseUrl + '//';
      try {
        const before = await countEntities(DataSourceSuggestion);
        const { admin, response } = await submit({
          suggestion_text: ' Add Snowflake ',
          email: 'attacker@example.com',
          organization_id: '00000000-0000-0000-0000-000000000099',
        });

        expect(response.statusCode).toBe(201);
        expect(response.body).toEqual({});
        expect(cloud.hits).toHaveLength(1);
        expect(cloud.hits[0]).toMatchObject({ method: 'POST', url: '/api/data-source-suggestions' });
        expect(JSON.parse(cloud.hits[0].body)).toEqual({
          suggestion_text: 'Add Snowflake',
          instance_id: instanceId,
          email: admin.user.email,
        });
        expect(await countEntities(DataSourceSuggestion)).toBe(before);
      } finally {
        await cloud.stop();
      }
    });

    it('should post to the default Cloud URL when none is configured', async () => {
      delete process.env.TOOLJET_CLOUD_API_URL;
      const post = jest.spyOn(SuggestionsService.prototype, 'postToCloud').mockResolvedValue(201);

      const { response } = await submit({ suggestion_text: 'Add Snowflake' });

      expect(response.statusCode).toBe(201);
      expect(post).toHaveBeenCalledTimes(1);
      expect(post.mock.calls[0][0]).toBe('https://app.tooljet.ai/api/data-source-suggestions');
    });

    it.each([
      ['a redirect', 302],
      ['a 429', 429],
      ['a 500', 500],
    ])('should answer 503 after %s from Cloud without retrying or following it', async (_label, status) => {
      const cloud = await startCloud((res, hit) =>
        hit.url === '/moved' ? res.writeHead(201).end() : res.writeHead(status, { Location: '/moved' }).end()
      );
      process.env.TOOLJET_CLOUD_API_URL = cloud.baseUrl;
      try {
        const { response } = await submit({ suggestion_text: 'Add Snowflake' });

        expect(response.statusCode).toBe(503);
        expect(cloud.hits).toHaveLength(1);
      } finally {
        await cloud.stop();
      }
    });

    it('should answer 503 when Cloud does not answer within 5 seconds', async () => {
      const cloud = await startCloud(() => undefined);
      process.env.TOOLJET_CLOUD_API_URL = cloud.baseUrl;
      try {
        const { response } = await submit({ suggestion_text: 'Add Snowflake' });

        expect(response.statusCode).toBe(503);
        expect(cloud.hits).toHaveLength(1);
      } finally {
        await cloud.stop();
      }
    }, 20_000);

    it('should not call Cloud for an invalid body', async () => {
      const post = jest.spyOn(SuggestionsService.prototype, 'postToCloud').mockResolvedValue(201);

      const { response } = await submit({ suggestion_text: '   ' });

      expect(response.statusCode).toBe(400);
      expect(post).not.toHaveBeenCalled();
    });
  });

  describe('POST /api/data-source-suggestions | Receive a suggestion from a self-hosted instance', () => {
    const instance_id = '00000000-0000-4000-8000-000000000001';
    // Every call that reaches the throttler shares this test client's IP bucket.
    let throttled = 0;
    const receive = (body: Record<string, unknown>) => {
      throttled++;
      return request(nestApp.getHttpServer()).post('/api/data-source-suggestions').send(body);
    };

    it('should reject the call with 403 and save nothing outside Cloud', async () => {
      const before = await countEntities(DataSourceSuggestion);

      const response = await request(nestApp.getHttpServer())
        .post('/api/data-source-suggestions')
        .send({ suggestion_text: 'Add Snowflake', instance_id, email: 'someone@example.com' });

      expect(response.statusCode).toBe(403);
      expect(await countEntities(DataSourceSuggestion)).toBe(before);
    });

    it('should save without a session and ignore a body organization_id', async () => {
      await asCloud(async () => {
        const response = await receive({
          suggestion_text: ' Add ClickHouse ',
          instance_id,
          email: 'selfhosted@example.com',
          organization_id: '00000000-0000-0000-0000-000000000099',
        });

        expect(response.statusCode).toBe(201);
        expect(response.body).toEqual({});
        const row = await getEntityRepository(DataSourceSuggestion).findOne({
          where: { suggestionText: 'Add ClickHouse' },
        });
        expect(row).toMatchObject({
          email: 'selfhosted@example.com',
          instanceId: instance_id,
          organizationId: null,
        });
      });
    });

    it.each([
      ['blank text', { suggestion_text: '  ', instance_id, email: 'a@example.com' }],
      ['a bad instance id', { suggestion_text: 'Add X', instance_id: 'not-a-uuid', email: 'a@example.com' }],
      ['a bad email', { suggestion_text: 'Add X', instance_id, email: 'not-an-email' }],
    ])('should reject %s with 400', async (_label, body) => {
      await asCloud(async () => {
        const response = await receive(body);
        expect(response.statusCode).toBe(400);
      });
    });

    it('should rate-limit one IP to 20 per hour', async () => {
      await asCloud(async () => {
        while (throttled < 20) {
          const ok = await receive({ suggestion_text: `x ${throttled}`, instance_id, email: 'a@example.com' });
          expect(ok.statusCode).toBe(201);
        }
        const limited = await receive({ suggestion_text: 'one too many', instance_id, email: 'a@example.com' });
        expect(limited.statusCode).toBe(429);
      });
    }, 60_000);
  });
});
