import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { closeTestApp, createAdmin, initTestApp } from 'test-helper';

/** @group platform */
describe('Storage on CE', () => {
  let app: INestApplication;

  beforeAll(async () => {
    ({ app } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  it('returns 501 from the storage routes', async () => {
    const admin = await createAdmin(app, 'storage-ce-admin@tooljet.io');
    const id = '00000000-0000-4000-8000-000000000000';
    const routes: Array<[method: 'get' | 'post' | 'patch' | 'delete', url: string]> = [
      ['get', '/api/storage/settings'],
      ['patch', '/api/storage/settings'],
      ['get', '/api/storage/buckets'],
      ['post', '/api/storage/buckets'],
      ['patch', `/api/storage/buckets/${id}`],
      ['delete', `/api/storage/buckets/${id}`],
      ['post', `/api/storage/buckets/${id}/visibility`],
      ['get', `/api/storage/buckets/${id}/objects`],
      ['post', `/api/storage/buckets/${id}/objects`],
      ['get', `/api/storage/objects/${id}/content`],
      ['patch', `/api/storage/objects/${id}`],
      ['delete', `/api/storage/objects/${id}`],
    ];

    const statuses: string[] = [];
    for (const [method, url] of routes) {
      const res = await request(app.getHttpServer())
        [method](url)
        .set('Cookie', admin.cookie)
        .set('tj-workspace-id', admin.workspace.id)
        .send({});
      statuses.push(`${method.toUpperCase()} ${url} ${res.status}`);
    }

    expect(statuses).toEqual(routes.map(([method, url]) => `${method.toUpperCase()} ${url} 501`));
  });

  it('has no public or signed file links', async () => {
    const id = '00000000-0000-4000-8000-000000000000';
    const publicLink = await request(app.getHttpServer()).get(`/api/storage/public/${'A'.repeat(43)}`);
    const signedLink = await request(app.getHttpServer()).get(`/api/storage/signed/${id}?exp=1&sig=${'a'.repeat(64)}`);

    expect([publicLink.status, signedLink.status]).toEqual([404, 404]);
  });
});
