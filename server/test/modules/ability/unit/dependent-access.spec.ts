import { DataSource, EntityManager } from 'typeorm';
import { AppBase } from '@entities/app_base.entity';
import { GranularPermissions } from '@entities/granular_permissions.entity';
import { User } from '@entities/user.entity';
import * as database from '@helpers/database.helper';
import { DEFAULT_USER_FOLDER_PERMISSIONS, DEFAULT_USER_PERMISSIONS } from '@modules/ability/constants';
import { AbilityUtilService } from '@modules/ability/util.service';
import { MODULES } from '@modules/app/constants/modules';
import { APP_TYPES } from '@modules/apps/constants';
import { canEditInBuilder } from '@modules/apps/dashboard/actions';
import { RolesRepository } from '@modules/roles/repository';

/** @group platform */
describe('Dependent access permissions', () => {
  afterEach(() => jest.restoreAllMocks());

  it.each([APP_TYPES.FRONT_END, APP_TYPES.MODULE])(
    'should preserve direct and owner grants while evaluating %s folder grants on the selected row',
    async (type) => {
      const query = (rows: object[]) => ({
        select: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        innerJoin: jest.fn().mockReturnThis(),
        distinct: jest.fn().mockReturnThis(),
        getRawMany: jest.fn().mockResolvedValue(rows),
      });
      const manager = {
        createQueryBuilder: jest.fn((entity) =>
          entity === AppBase ? query([{ id: 'owned' }]) : query([{ appId: 'folder-only' }])
        ),
      } as unknown as EntityManager;
      jest.spyOn(database, 'getConnectionInstance').mockReturnValue({ manager } as DataSource);
      const service = new AbilityUtilService({} as RolesRepository);
      const user = { id: 'user', organizationId: 'workspace' } as User;
      const direct = [
        { isAll: false, appsGroupPermissions: { canEdit: true, groupApps: [{ appId: 'direct' }] } },
      ] as GranularPermissions[];
      const appPermissions =
        type === APP_TYPES.MODULE
          ? await service.createUserModulesPermissions(direct, [], user, manager, true)
          : await service.createUserAppsPermissions(direct, [], user, manager, type, false, true);
      const appResource = type === APP_TYPES.MODULE ? MODULES.MODULES : MODULES.APP;
      const folderResource = type === APP_TYPES.MODULE ? MODULES.MODULE_FOLDER : MODULES.FOLDER;
      const permissions = {
        ...DEFAULT_USER_PERMISSIONS,
        isBuilder: true,
        [appResource]: appPermissions,
        [folderResource]: { ...DEFAULT_USER_FOLDER_PERMISSIONS, editAppsInFoldersId: ['shared'] },
      };

      expect(canEditInBuilder(permissions, type, 'folder-only', null)).toBe(false);
      expect(canEditInBuilder(permissions, type, 'folder-only', 'shared')).toBe(true);
      expect(canEditInBuilder(permissions, type, 'direct', null)).toBe(true);
      expect(canEditInBuilder(permissions, type, 'owned', null)).toBe(true);

      const ordinary =
        type === APP_TYPES.MODULE
          ? await service.createUserModulesPermissions(direct, [], user, manager)
          : await service.createUserAppsPermissions(direct, [], user, manager);
      expect(ordinary.editableAppsId).toContain('folder-only');
    }
  );
});
