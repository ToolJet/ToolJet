/** @group platform */
import { FeatureAbilityFactory, FeatureAbility } from '@modules/folders/ability/index';
import { FEATURE_KEY, FOLDER_V2_FEATURES } from '@modules/folders/constants';
import { APP_TYPES } from '@modules/apps/constants';
import { MODULES } from '@modules/app/constants/modules';
import { DEFAULT_USER_FOLDER_PERMISSIONS } from '@modules/ability/constants';
import { Folder } from '@entities/folder.entity';
import { buildAbilityViaFactory, expectFeatures } from 'test-helper';

const factory = new FeatureAbilityFactory(null as never);

const build = (permissions: Record<string, unknown>, request: Record<string, unknown> = {}) =>
  buildAbilityViaFactory<FeatureAbility>(factory, permissions, undefined, request);

const TYPES = [APP_TYPES.FRONT_END, APP_TYPES.MODULE, APP_TYPES.WORKFLOW];
const writes = (type: APP_TYPES) => {
  const keys = FOLDER_V2_FEATURES[type];
  return [keys.create, keys.update, keys.delete];
};
const reads = (type: APP_TYPES) => [FOLDER_V2_FEATURES[type].list, FOLDER_V2_FEATURES[type].get];

const CREATE_PERMISSION: Record<APP_TYPES, string> = {
  [APP_TYPES.FRONT_END]: 'folderCreate',
  [APP_TYPES.MODULE]: 'moduleFolderCreate',
  [APP_TYPES.WORKFLOW]: 'workflowFolderCreate',
};
const DELETE_PERMISSION: Record<APP_TYPES, string> = {
  [APP_TYPES.FRONT_END]: 'folderDelete',
  [APP_TYPES.MODULE]: 'moduleFolderDelete',
  [APP_TYPES.WORKFLOW]: 'workflowFolderDelete',
};
const FOLDER_BUCKET: Record<APP_TYPES, MODULES> = {
  [APP_TYPES.FRONT_END]: MODULES.FOLDER,
  [APP_TYPES.MODULE]: MODULES.MODULE_FOLDER,
  [APP_TYPES.WORKFLOW]: MODULES.WORKFLOW_FOLDER,
};

describe('Folders v2 ability | dashboard and External API v2 rules in one place', () => {
  for (const type of TYPES) {
    describe(`${type} folders`, () => {
      const keys = FOLDER_V2_FEATURES[type];
      const request = (extra: Record<string, unknown> = {}) => ({ tj_folder_type: type, ...extra });

      it('should let every member list and read folders, visibility being the 404 and list scope', async () => {
        const ability = await build({}, request());
        expectFeatures(ability, Folder, { allowed: reads(type), denied: writes(type) });
      });

      it('should let a workspace admin and a super admin create, rename and delete', async () => {
        for (const role of [{ isAdmin: true }, { superAdmin: true }]) {
          const ability = await build(role, request());
          expectFeatures(ability, Folder, { allowed: [...writes(type), ...reads(type)] });
        }
      });

      it('should grant create and rename from the folder-type create permission, as the dashboard does', async () => {
        const ability = await build({ userPermission: { [CREATE_PERMISSION[type]]: true } }, request());
        expectFeatures(ability, Folder, {
          allowed: [keys.create, keys.update, FEATURE_KEY.CREATE_FOLDER],
          denied: [keys.delete],
        });
      });

      it('should grant delete from the folder-type delete permission only', async () => {
        const ability = await build({ userPermission: { [DELETE_PERMISSION[type]]: true } }, request());
        expectFeatures(ability, Folder, { allowed: [keys.delete], denied: [keys.create, keys.update] });
      });

      it('should let the folder creator rename and delete their own folder', async () => {
        const ability = await build({}, request({ tj_allow_owner_folder_manage: true }));
        expectFeatures(ability, Folder, { allowed: [keys.update, keys.delete], denied: [keys.create] });
      });

      it('should let a builder rename, leaving the per-folder check to the service', async () => {
        const ability = await build({ isBuilder: true }, request());
        expectFeatures(ability, Folder, { allowed: [keys.update], denied: [keys.create, keys.delete] });
      });

      it('should let a granular edit grant on this folder rename it, but not another folder', async () => {
        const userPermission = {
          [FOLDER_BUCKET[type]]: { ...DEFAULT_USER_FOLDER_PERMISSIONS, editableFoldersId: ['folder-1'] },
        };
        const granted = await build({ userPermission }, request({ tj_resource_id: 'folder-1' }));
        expectFeatures(granted, Folder, { allowed: [keys.update], denied: [keys.create, keys.delete] });

        const other = await build({ userPermission }, request({ tj_resource_id: 'folder-2' }));
        expectFeatures(other, Folder, { denied: [keys.update] });
      });
    });
  }

  it('should not let the app-folder create permission create module or workflow folders', async () => {
    for (const type of [APP_TYPES.MODULE, APP_TYPES.WORKFLOW]) {
      const ability = await build({ userPermission: { folderCreate: true } }, { tj_folder_type: type });
      expectFeatures(ability, Folder, { denied: [FOLDER_V2_FEATURES[type].create] });
    }
  });
});
