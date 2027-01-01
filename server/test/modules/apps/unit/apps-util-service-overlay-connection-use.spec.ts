/** @group platform */
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { ormconfig } from 'ormconfig';
import { App } from '@entities/app.entity';
import { setConnectionInstance } from '@helpers/database.helper';
import { AppsUtilService } from '@modules/apps/util.service';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';

// A request that holds one connection while it waits for another can starve the pool: enough of them
// at once each hold one, none can get a second, and all fail at the acquire timeout. A pool of one
// makes a single request do that.
describe('AppsUtilService.overlayAppMetadata on a pool with one connection', () => {
  const organizationId = randomUUID();
  const appId = randomUUID();
  const branchId = randomUUID();
  const userId = randomUUID();
  const gitDetails = new GitSyncConfigsUtilService();
  let dataSource: DataSource;
  let service: AppsUtilService;

  beforeAll(async () => {
    dataSource = await new DataSource({
      ...ormconfig,
      connectTimeoutMS: 1000,
      extra: { max: 1 },
    } as never).initialize();
    setConnectionInstance(dataSource);
    await dataSource.query(`INSERT INTO organizations (id, name, slug) VALUES ($1::uuid, $1::text, $1::text)`, [
      organizationId,
    ]);
    await dataSource.query(
      `INSERT INTO organization_git_sync_branches (id, organization_id, branch_name, is_default) VALUES ($1, $2, 'main', true)`,
      [branchId, organizationId]
    );
    await dataSource.query(`INSERT INTO users (id, email) VALUES ($1::uuid, $1::text || '@tooljet.test')`, [userId]);
    await dataSource.query(`INSERT INTO apps (id, organization_id, user_id, type) VALUES ($1, $2, $3, 'front-end')`, [
      appId,
      organizationId,
      userId,
    ]);
    await dataSource.query(
      `INSERT INTO app_versions (app_id, name, branch_id, version_type, status, app_name, slug)
       VALUES ($1, 'v1', $2, 'version', 'DRAFT', 'Orders', $3)`,
      [appId, branchId, `orders-${appId}`]
    );
    service = new AppsUtilService(
      ...([
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        gitDetails,
      ] as unknown as ConstructorParameters<typeof AppsUtilService>)
    );
  });

  afterAll(async () => {
    await dataSource.query(`DELETE FROM organizations WHERE id = $1`, [organizationId]);
    await dataSource.query(`DELETE FROM users WHERE id = $1`, [userId]);
    await dataSource.destroy();
  });

  it('should fill in the app name and slug', async () => {
    const app = { id: appId, organizationId, type: 'front-end' } as App;

    await service.overlayAppMetadata(app);

    expect(app).toMatchObject({ name: 'Orders', slug: `orders-${appId}` });
  });

  // Without a manager, getDetails opens its own transaction and reads the license inside it.
  it('should read the git details outside a transaction', async () => {
    const getDetails = jest.spyOn(gitDetails, 'getDetails');

    await service.overlayAppMetadata({ id: appId, organizationId, type: 'front-end' } as App);

    const { manager } = getDetails.mock.calls[0][2];
    expect(manager.queryRunner).toBeUndefined();
  });
});
