export const PLUGIN_DYNAMIC_CONNECTION_PARAM_KEYS = {
  mssql: ['host', 'database'],
  mysql: ['host', 'database'],
  postgresql: ['host', 'database'],
  fujitsupostgres: ['host', 'database'],
  s3: ['bucket'],
  snowflake: ['database', 'warehouse', 'role'],
};
