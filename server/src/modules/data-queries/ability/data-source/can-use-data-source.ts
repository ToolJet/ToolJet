import { UserDataSourcePermissions } from '@modules/ability/types';

/**
 * Whether the user may use a data source: configure or use rights on it, either on all data sources or on this id.
 * Shared by every ability that grants access through the data source permission group.
 */
export const canUseDataSource = (
  permissions: UserDataSourcePermissions | undefined,
  dataSourceId: unknown
): boolean => {
  if (!permissions) return false;
  if (permissions.isAllConfigurable || permissions.isAllUsable) return true;
  return (
    typeof dataSourceId === 'string' &&
    (!!permissions.configurableDataSourceId?.includes(dataSourceId) ||
      !!permissions.usableDataSourcesId?.includes(dataSourceId))
  );
};
