import { isSuperAdmin } from '@helpers/utils.helper';
import { User } from '@entities/user.entity';
import { MODULES } from '@modules/app/constants/modules';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { UserPermissions } from '@modules/ability/types';

/**
 * Ids of the data sources the caller may see, or null when they may see all of them. Mirrors the
 * dashboard list (`DataSourcesRepository.allGlobalDS`); sample data sources are visible to everyone.
 */
export function viewableDataSourceIdsV2(permissions: UserPermissions): string[] | null {
  if (permissions.isAdmin || permissions.isSuperAdmin) return null;
  if (permissions.dataSourceCreate || permissions.dataSourceDelete) return null;
  const dataSources = permissions[MODULES.GLOBAL_DATA_SOURCE];
  if (!dataSources) return [];
  if (dataSources.isAllConfigurable || dataSources.isAllUsable) return null;
  return [...new Set([...(dataSources.usableDataSourcesId ?? []), ...(dataSources.configurableDataSourceId ?? [])])];
}

// Leaves the resolved permissions on `holder` so the ability factory can reuse them.
export async function loadViewableDataSourceIdsV2(
  abilityService: AbilityService,
  user: User,
  workspaceId: string,
  holder: { tj_user_permissions?: UserPermissions } = {}
): Promise<string[] | null> {
  if (isSuperAdmin(user)) return null;
  holder.tj_user_permissions ??= await abilityService.resourceActionsPermission(user, {
    organizationId: workspaceId,
    resources: [{ resource: MODULES.GLOBAL_DATA_SOURCE }],
  });
  return viewableDataSourceIdsV2(holder.tj_user_permissions);
}
