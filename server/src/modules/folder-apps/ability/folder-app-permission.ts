import { App } from '@entities/app.entity';
import { Folder } from '@entities/folder.entity';
import { FolderApp } from '@entities/folder_app.entity';
import { User } from '@entities/user.entity';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { MODULES } from '@modules/app/constants/modules';
import { ResourceDetails } from '@modules/app/types';
import { FEATURE_KEY } from '../constants';
import { FeatureAbilityFactory } from '.';

export const FOLDER_APP_RESOURCES: ResourceDetails[] = [
  { resourceType: MODULES.FOLDER },
  { resourceType: MODULES.WORKFLOW_FOLDER },
  { resourceType: MODULES.MODULE_FOLDER },
];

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
  app: Pick<App, 'userId' | 'type'>
): Promise<boolean> {
  const ability = await new FeatureAbilityFactory(abilityService).createAbility(
    user,
    { moduleName: MODULES.FOLDER_APPS, features: [feature] },
    FOLDER_APP_RESOURCES,
    { tj_resource_id: folder.id, tj_folder_type: folder.type, ...singleFolderAppContext(folder, app, user.id) }
  );
  return ability.can(feature, FolderApp, folder.id);
}
