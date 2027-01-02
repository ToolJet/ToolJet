import { useSyncExternalStore } from 'react';
import { isEqual } from 'lodash';

import { authenticationService } from '@/_services/authentication.service';

export interface DataSourceSessionScope {
  workspaceId: string | null;
  userId: string | null;
  authorization: number;
}

let previousSession: typeof authenticationService.currentSessionValue | undefined;
let previousPermissions: unknown[];
let scope: DataSourceSessionScope = { workspaceId: null, userId: null, authorization: 0 };

export function getDataSourceSessionScope() {
  const session = authenticationService.currentSessionValue;
  if (session === previousSession) return scope;

  const permissions = [
    session?.authentication_status,
    session?.authentication_failed,
    session?.isOrgSwitchingFailed,
    session?.admin,
    session?.super_admin,
    session?.role?.id,
    session?.user_permissions?.data_source_create,
    session?.user_permissions?.data_source_delete,
    session?.data_source_group_permissions,
    session?.data_source_folder_group_permissions,
  ];
  // Compare once per session update and use a small revision in keys and row lookups.
  const authorization = isEqual(permissions, previousPermissions) ? scope.authorization : scope.authorization + 1;
  const invalidSession =
    session?.authentication_status === false || session?.authentication_failed || session?.isOrgSwitchingFailed;
  const workspaceId = invalidSession ? null : (session?.current_organization_id ?? null);
  const userId = session?.current_user?.id ?? null;
  if (scope.workspaceId !== workspaceId || scope.userId !== userId || scope.authorization !== authorization) {
    scope = { workspaceId, userId, authorization };
  }
  previousSession = session;
  previousPermissions = permissions;
  return scope;
}

function subscribe(onChange: () => void) {
  const subscription = authenticationService.currentSession.subscribe(onChange);
  return () => subscription.unsubscribe();
}

export function useDataSourceSessionScope() {
  return useSyncExternalStore(subscribe, getDataSourceSessionScope);
}
