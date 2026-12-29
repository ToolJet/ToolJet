import { INestApplication } from '@nestjs/common';
import { PostgresQueryRunner } from 'typeorm/driver/postgres/PostgresQueryRunner';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { MODULES } from '@modules/app/constants/modules';
import {
  closeTestApp,
  createAdmin,
  createEndUser,
  createUserGroupPermissions,
  getDefaultDataSource,
  grantAppPermission,
  initTestApp,
  seedDashboardApp,
} from 'test-helper';

/** @group platform */
describe('App and folder permission reads', () => {
  let app: INestApplication;

  beforeAll(async () => {
    ({ app } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  it('keeps the same number of group rows when a member gains more apps and preserves separate grants', async () => {
    const owner = await createAdmin(app, 'grant-owner@tooljet.io');
    const { user } = await createEndUser(app, 'grant-member@tooljet.io', { workspace: owner.workspace });
    const [edit, view] = await createUserGroupPermissions(app, user, ['can-edit-selected', 'can-read-selected']);
    const seed = async (name: string) => (await seedDashboardApp(app, { user: owner.user, name })).app;
    const first = await seed('First');
    const second = await seed('Second');
    const readOnly = await seed('Read only');
    await grantAppPermission(app, first, edit.groupId, { update: true });
    await grantAppPermission(app, readOnly, view.groupId, { read: true });
    const service = app.get(AbilityService);
    const read = async () => {
      const sql = jest.spyOn(PostgresQueryRunner.prototype, 'query');
      try {
        const result = await service.resourceActionsPermission(user, {
          organizationId: owner.workspace.id,
          resources: [{ resource: MODULES.APP }, { resource: MODULES.FOLDER }],
        });
        const [statement, params] = sql.mock.calls.find(([q]) =>
          q.includes('FROM "permission_groups" "groupPermissions"')
        );
        const rows = await getDefaultDataSource().query(statement, params);
        return { rows: rows.length, grants: result[MODULES.APP] };
      } finally {
        sql.mockRestore();
      }
    };
    const before = await read();
    await grantAppPermission(app, second, edit.groupId, { update: true });
    const after = await read();
    expect(after.grants.editableAppsId.sort()).toEqual([first.id, second.id].sort());
    expect(after.grants.viewableAppsId).toEqual([readOnly.id]);
    expect(after.rows).toBe(before.rows);
  });
});
