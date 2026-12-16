import { App } from '@entities/app.entity';
import { Folder } from '@entities/folder.entity';
import { FolderApp } from '@entities/folder_app.entity';
import { User } from '@entities/user.entity';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { MODULES } from '@modules/app/constants/modules';
import { ResourceDetails } from '@modules/app/types';
import { APP_TYPES } from '@modules/apps/constants';
import { FEATURE_KEY } from '../constants';
import { FeatureAbilityFactory } from '.';

export const FOLDER_APP_RESOURCES: ResourceDetails[] = [
  { resourceType: MODULES.FOLDER },
  { resourceType: MODULES.WORKFLOW_FOLDER },
  { resourceType: MODULES.MODULE_FOLDER },
];

const APP_RESOURCE_BY_FOLDER_TYPE: Partial<Record<APP_TYPES, MODULES>> = {
  [APP_TYPES.WORKFLOW]: MODULES.WORKFLOWS,
  [APP_TYPES.MODULE]: MODULES.MODULES,
};

// An add also needs the caller's edit access on the apps themselves, which only their own bucket carries.
export const folderAppResources = (folderType: string | undefined, addingApps: boolean): ResourceDetails[] =>
  addingApps
    ? [...FOLDER_APP_RESOURCES, { resourceType: APP_RESOURCE_BY_FOLDER_TYPE[folderType as APP_TYPES] ?? MODULES.APP }]
    : FOLDER_APP_RESOURCES;

export const singleFolderAppContext = (
  folder: Pick<Folder, 'createdBy' | 'type'>,
  app: Pick<App, 'userId' | 'type'>,
  userId: string
) => ({
  tj_allow_owner_folder_app_create: folder.createdBy === userId && app.userId === userId,
  tj_allow_owner_folder_app_delete: folder.createdBy === userId,
  tj_folder_app_type_mismatch: !!(folder.type && app.type && folder.type !== app.type),
});

// The dashboard's add-to-folder / remove-from-folder rule for one app, evaluated outside a request.
export async function canMutateFolderApp(
  abilityService: AbilityService,
  user: User,
  feature: FEATURE_KEY.CREATE_FOLDER_APP | FEATURE_KEY.DELETE_FOLDER_APP,
  folder: Pick<Folder, 'id' | 'createdBy' | 'type'>,
  // No id: an app the user is creating, so they own it.
  app: Pick<App, 'userId' | 'type'> & Partial<Pick<App, 'id'>>
): Promise<boolean> {
  const appIds = app.id ? [app.id] : [];
  const ability = await new FeatureAbilityFactory(abilityService).createAbility(
    user,
    { moduleName: MODULES.FOLDER_APPS, features: [feature] },
    folderAppResources(folder.type, true),
    {
      tj_resource_id: folder.id,
      tj_folder_type: folder.type,
      ...singleFolderAppContext(folder, app, user.id),
      // The dashboard's guard sets these on add and remove alike; only an add reads them.
      tj_folder_add_app_ids: appIds,
      tj_folder_add_owned_app_ids: app.userId === user.id ? appIds : [],
    }
  );
  return ability.can(feature, FolderApp, folder.id);
}
