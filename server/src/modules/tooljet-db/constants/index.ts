export enum FEATURE_KEY {
  PROXY_POSTGREST = 'proxy_postgrest',
  VIEW_TABLES = 'view_tables',
  VIEW_TABLE = 'view_table',
  CREATE_TABLE = 'create_table',
  RENAME_TABLE = 'rename_table',
  DROP_TABLE = 'drop_table',
  ADD_COLUMN = 'add_column',
  DROP_COLUMN = 'drop_column',
  BULK_UPLOAD = 'bulk_upload',
  EDIT_COLUMN = 'edit_column',
  ADD_FOREIGN_KEY = 'add_foreign_key',
  UPDATE_FOREIGN_KEY = 'update_foreign_key',
  DELETE_FOREIGN_KEY = 'delete_foreign_key',
  PROMOTE_TABLE = 'promote_table',
  PROMOTE_TABLE_PREVIEW = 'promote_table_preview',
  REPAIR_BASELINE = 'repair_baseline',
  BASELINE_REPORT = 'baseline_report',
  TABLE_MIGRATIONS = 'table_migrations',
  TABLE_DEPENDENTS = 'table_dependents',
  ADD_RAW_SQL_MIGRATION = 'add_raw_sql_migration',
  REVERT_MIGRATION = 'revert_migration',
  SQL_EXECUTION = 'sql_execution',
  SET_ROW_DEFAULT = 'set_row_default',
}

/**
 * Set on a proxy READ answered from a development twin because the workspace no longer has multi-environment
 * while the table's data sits in a higher one. The twin is empty, so without this the response reads as data loss.
 */
export const TJDB_NOTICE_HEADER = 'X-TJDB-Notice';
export const TJDB_NOTICE_DATA_IN_HIGHER_ENVIRONMENT = 'data-in-higher-environment';
