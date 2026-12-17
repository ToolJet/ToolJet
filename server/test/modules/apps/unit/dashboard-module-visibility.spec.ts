import { join } from 'path';
import { DataSource } from 'typeorm';
import { User } from '@entities/user.entity';
import type { UserPermissions } from '@modules/ability/types';
import { MODULES } from '@modules/app/constants/modules';
import { APP_TYPES } from '@modules/apps/constants';
import { AppsUtilService } from '@modules/apps/util.service';
import { USER_TYPE } from '@modules/users/constants/lifecycle';

class DashboardQueryDataSource extends DataSource {
  loadMetadata() {
    return this.buildMetadatas();
  }
}

/** @group platform */
describe('Dashboard module visibility', () => {
  const dataSource = new DashboardQueryDataSource({
    type: 'postgres',
    entities: [join(__dirname, '../../../../src/**/*.entity.ts')],
  });

  beforeAll(() => dataSource.loadMetadata());

  it('reads unordered IDs without joining versions and keeps the module visibility rules', async () => {
    const user = Object.assign(new User(), { organizationId: 'workspace', userType: USER_TYPE.DEFAULT });
    const permissions = {
      [MODULES.MODULES]: {
        editableAppsId: ['owned', 'hidden'],
        viewableAppsId: ['reusable'],
        hiddenAppsId: ['owned', 'hidden'],
        ownedAppsId: ['owned'],
        hideAll: false,
        isAllEditable: false,
        isAllViewable: false,
      },
    } as UserPermissions;
    const service: AppsUtilService = Object.create(AppsUtilService.prototype);
    const queryRunner = dataSource.createQueryRunner();
    const execute = jest.spyOn(queryRunner, 'query').mockResolvedValue({ records: [{ id: 'owned' }, { id: 'reusable' }] });

    await expect(service.findVisibleAppIds(user, APP_TYPES.MODULE, permissions, queryRunner.manager)).resolves.toEqual([
      'owned',
      'reusable',
    ]);
    expect(execute).toHaveBeenCalledTimes(1);
    const [[sql, params]] = execute.mock.calls;
    expect(sql).toMatch(/^SELECT "apps"\."id" AS "id" FROM "apps" "apps"/);
    expect(sql).not.toMatch(/app_versions|ORDER BY/i);
    expect(sql).toContain('AND "apps"."id" IN (');
    expect(params).toEqual(['workspace', 'module', null, 'owned', 'reusable']);
  });
});
