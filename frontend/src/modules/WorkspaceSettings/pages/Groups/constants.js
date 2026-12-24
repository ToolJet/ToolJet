export const RESOURCE_TYPE = {
  APPS: 'app',
  DATA_SOURCES: 'data_source',
  WORKFLOWS: 'workflow',
  FOLDERS: 'folder',
  MODULES: 'module',
  WORKFLOW_FOLDERS: 'workflow_folder',
  MODULE_FOLDERS: 'module_folder',
  DATA_SOURCE_FOLDERS: 'data_source_folder',
  TOOLJET_DB_TABLES: 'tooljet_db_table',
};

export const APP_TYPES = {
  FRONT_END: 'front-end',
  WORKFLOW: 'workflow',
  MODULE: 'module',
};

export const RESOURCE_NAME_MAPPING = {
  [RESOURCE_TYPE.APPS]: 'Apps',
  [RESOURCE_TYPE.DATA_SOURCES]: 'Data Sources',
  [RESOURCE_TYPE.WORKFLOWS]: 'Workflows',
  [RESOURCE_TYPE.FOLDERS]: 'App folders',
  [RESOURCE_TYPE.MODULES]: 'Modules',
  [RESOURCE_TYPE.WORKFLOW_FOLDERS]: 'Workflow folders',
  [RESOURCE_TYPE.MODULE_FOLDERS]: 'Module folders',
  [RESOURCE_TYPE.DATA_SOURCE_FOLDERS]: 'Data source folders',
  [RESOURCE_TYPE.TOOLJET_DB_TABLES]: 'ToolJet Database',
};

const tooljetDbPicks = (permission) => permission?.groupTooljetDbTables ?? [];

// Resources with Full access / Build with radios plus Restrict query run.
export const ACCESS_LEVEL_VARIANTS = {
  dataSource: {
    resourceType: RESOURCE_TYPE.DATA_SOURCES,
    groupPermissionKey: 'dataSourcesGroupPermission',
    stateKey: 'initialPermissionStateDs',
    fullAccess: {
      key: 'canConfigure',
      label: 'Configure',
      rowHelperText: 'Access & edit connection details',
      dialogHelperText: 'Access and edit connection detail',
      cy: 'configure',
    },
    restrictHelperText: 'Prevent running queries from this data source',
    allResourcesLabel: 'All data source',
    pickedResourceNames: (permission) => permission?.groupDataSources?.map(({ dataSource }) => dataSource?.name),
    icon: 'datasource',
    cy: 'datasource',
    nameCy: 'datasources-text',
  },
  tooljetDb: {
    resourceType: RESOURCE_TYPE.TOOLJET_DB_TABLES,
    groupPermissionKey: 'tooljetDbTablesGroupPermission',
    stateKey: 'initialPermissionStateTjdb',
    fullAccess: {
      key: 'canEdit',
      label: 'Edit',
      rowHelperText: 'Change tables, columns & rows',
      dialogHelperText: 'Change tables, columns & rows',
      cy: 'edit',
    },
    restrictHelperText: 'Prevent running queries on these tables',
    allResourcesLabel: 'All tables',
    pickedResourceNames: (permission) => tooljetDbPicks(permission).map(({ table }) => table?.tableName),
    emptyState: { canEdit: false, canUse: false, canRunQuery: true },
    picks: (permission) => tooljetDbPicks(permission),
    pickId: (pick) => pick.tableId,
    toResourceItem: (tableId) => ({ tableId }),
    toOption: ({ table }) => ({ name: table.tableName, value: table.id, label: table.tableName }),
    icon: 'table',
    cy: 'tjdb',
    nameCy: 'tjdb-text',
  },
};
