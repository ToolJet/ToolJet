/**
 * AddLibraryStaticDataSource gives every workspace the static `library` source, but skips a workspace that
 * already has an active data source version named `librarydefault` on its default branch (the name is unique
 * per branch, so the insert would fail the whole batch).
 *
 * @group platform
 */
import { INestApplication } from '@nestjs/common';
import {
  initTestApp,
  closeTestApp,
  createUser,
  createDataSource,
  ensureAppEnvironments,
  getDefaultDataSource,
} from 'test-helper';
import { App } from '@entities/app.entity';
import { AddLibraryStaticDataSource1792100000001 } from '@migrations/data/1792100000001-AddLibraryStaticDataSource';

describe('AddLibraryStaticDataSource migration', () => {
  let app: INestApplication;

  beforeAll(async () => {
    ({ app } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  const libraryRows = (organizationId: string) =>
    getDefaultDataSource().query(`SELECT id FROM data_sources WHERE organization_id = $1 AND kind = 'library'`, [
      organizationId,
    ]);

  it('should skip a workspace that already uses the name librarydefault and still add the row to a clean one', async () => {
    const taken = await createUser(app, { email: 'lib-taken@tooljet.io' });
    const clean = await createUser(app, { email: 'lib-clean@tooljet.io' });
    await ensureAppEnvironments(app, taken.organization.id);
    await ensureAppEnvironments(app, clean.organization.id);
    await createDataSource(app, {
      name: 'librarydefault',
      kind: 'restapi',
      application: { organizationId: taken.organization.id } as App,
    });

    const queryRunner = getDefaultDataSource().createQueryRunner();
    await queryRunner.connect();
    try {
      await expect(new AddLibraryStaticDataSource1792100000001().up(queryRunner)).resolves.toBeUndefined();
    } finally {
      await queryRunner.release();
    }

    expect(await libraryRows(taken.organization.id)).toEqual([]);
    expect(await libraryRows(clean.organization.id)).toHaveLength(1);
  });
});
