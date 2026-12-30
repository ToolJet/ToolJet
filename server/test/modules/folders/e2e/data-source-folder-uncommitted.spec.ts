import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import {
  initTestApp,
  closeTestApp,
  createUser,
  login,
  findEntity,
  saveEntity,
  resolveOrSeedDefaultBranch,
} from 'test-helper';
import { Folder } from '@entities/folder.entity';
import { FolderDataSource } from '@entities/folder_data_source.entity';
import { DataSource } from '@entities/data_source.entity';
import { DataSourceVersion } from '@entities/data_source_version.entity';
import { DATA_SOURCE_FOLDER_TYPE } from '@modules/folders/constants';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';

/** @group platform */
describe('Data source folder rename and delete with single-branch git sync', () => {
  let nestApp: INestApplication;

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60_000);

  const setup = async (email: string) => {
    const { organization } = await createUser(nestApp, { email, groups: ['all_users', 'admin'] });
    const { tokenCookie } = await login(nestApp, email);
    const branch = await resolveOrSeedDefaultBranch(organization.id);
    const folder = await saveEntity(Folder, {
      name: 'Before',
      organizationId: organization.id,
      type: DATA_SOURCE_FOLDER_TYPE,
    } as Folder);
    const dataSource = await saveEntity(DataSource, {
      name: 'pushed',
      kind: 'restapi',
      type: 'default',
      scope: 'global',
      organizationId: organization.id,
    } as any);
    await saveEntity(DataSourceVersion, {
      dataSourceId: dataSource.id,
      branchId: branch.id,
      name: 'pushed',
      isActive: true,
      isSynced: true,
    } as any);
    await saveEntity(FolderDataSource, {
      folderId: folder.id,
      dataSourceId: dataSource.id,
      branchId: branch.id,
    } as any);
    jest.spyOn(GitSyncConfigsUtilService.prototype, 'getDetails').mockResolvedValue({
      isEnabled: true,
      isMultiBranchingEnabled: false,
      options: { type: null, defaultBranch: { id: branch.id, name: branch.name }, isBranchingEnabled: false },
      orgGit: null,
    } as never);
    const dirty = async () =>
      (await findEntity(DataSourceVersion, { dataSourceId: dataSource.id, branchId: branch.id }))!
        .hasUncommittedChanges;
    const as = (req: request.Test) => req.set('Cookie', tokenCookie).set('tj-workspace-id', organization.id);
    return { folder, dirty, as };
  };

  it('should mark the folder data sources uncommitted on rename, but not when the name is unchanged', async () => {
    const { folder, dirty, as } = await setup('ds-folder-rename@tooljet.io');
    const rename = (name: string) =>
      as(request(nestApp.getHttpServer()).put(`/api/folders/${folder.id}`))
        .send({ name })
        .expect(200);

    await rename('Before');
    expect(await dirty()).toBe(false);

    await rename('After');
    expect(await dirty()).toBe(true);
  });

  it('should mark the folder data sources uncommitted when the folder is deleted', async () => {
    const { folder, dirty, as } = await setup('ds-folder-delete@tooljet.io');

    await as(request(nestApp.getHttpServer()).delete(`/api/folders/${folder.id}`)).expect(200);

    expect(await dirty()).toBe(true);
  });
});
