import { MODULES } from '@modules/app/constants/modules';
import { UserPermissions } from '@modules/ability/types';
import { APP_TYPES } from '../constants';

// The permission bucket the ability factory resolves for each app type.
export const PERMISSION_RESOURCE_BY_APP_TYPE: Record<APP_TYPES, MODULES> = {
  [APP_TYPES.FRONT_END]: MODULES.APP,
  [APP_TYPES.MODULE]: MODULES.MODULES,
  [APP_TYPES.WORKFLOW]: MODULES.WORKFLOWS,
};

/** Ids of the resources of `type` the caller may see, or null when they may see all of them. */
export function viewableAppIdsV2(permissions: UserPermissions, type: APP_TYPES): string[] | null {
  if (permissions.isAdmin || permissions.isSuperAdmin) return null;
  if (type === APP_TYPES.WORKFLOW) {
    const workflows = permissions[MODULES.WORKFLOWS];
    if (!workflows) return [];
    if (workflows.isAllEditable || workflows.isAllExecutable) return null;
    return [...new Set([...(workflows.editableWorkflowsId ?? []), ...(workflows.executableWorkflowsId ?? [])])];
  }
  const apps = permissions[PERMISSION_RESOURCE_BY_APP_TYPE[type]];
  if (!apps) return [];
  if (apps.isAllEditable || apps.isAllViewable) return null;
  return [...new Set([...(apps.editableAppsId ?? []), ...(apps.viewableAppsId ?? [])])];
}

export function canViewAppV2(permissions: UserPermissions, app: { id: string; type: string }): boolean {
  const ids = viewableAppIdsV2(permissions, app.type as APP_TYPES);
  return ids === null || ids.includes(app.id);
}
