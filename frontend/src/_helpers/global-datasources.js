import { authenticationService } from '@/_services';

// `id` must be passed as an explicit `null` for a page-level check ("does the user hold a grant on any data
// source?"). An omitted or `undefined` id stays a per-data-source check against no data source, so callers that
// forget it (e.g. a not-yet-selected data source in DynamicForm) are denied rather than silently allowed.
const hasGrant = (grantedIds, id) => (id === null ? grantedIds?.length > 0 : Boolean(grantedIds?.includes(id)));

const canAnyGroupPerformAction = (action, id) => {
  let { user_permissions, data_source_group_permissions, super_admin, admin } =
    authenticationService.currentSessionValue;
  const canCreateDataSource = super_admin || admin || user_permissions?.data_source_create;
  const canDeleteDataSource = super_admin || admin || user_permissions?.data_source_delete;
  const canConfigureDataSource =
    canCreateDataSource ||
    data_source_group_permissions?.is_all_configurable ||
    hasGrant(data_source_group_permissions?.configurable_data_source_id, id);
  const canUseDataSource =
    canConfigureDataSource ||
    data_source_group_permissions?.is_all_usable ||
    hasGrant(data_source_group_permissions?.usable_data_sources_id, id);

  switch (action) {
    case 'data_source_create':
      return Boolean(canCreateDataSource);
    case 'data_source_delete':
      return Boolean(canDeleteDataSource);
    case 'read':
      return Boolean(canUseDataSource);
    case 'update':
      return Boolean(canConfigureDataSource);
    default:
      return false;
  }
};

export const canUseDataSourceForQuery = (dataSourceId) => {
  return canAnyGroupPerformAction('read', dataSourceId);
};

export const canCreateDataSource = () => {
  return canAnyGroupPerformAction('data_source_create');
};

export const canDeleteDataSource = () => {
  return canAnyGroupPerformAction('data_source_delete');
};

export const canReadDataSource = (id) => {
  return canAnyGroupPerformAction('read', id);
};

export const canUpdateDataSource = (id) => {
  return canAnyGroupPerformAction('update', id);
};
