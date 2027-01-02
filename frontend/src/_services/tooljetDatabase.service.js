import config from 'config';
import HttpClient from '@/_helpers/http-client';
import { deepClone } from '@/_helpers/utilities/utils.helpers';
import { authHeader } from '@/_helpers';
import _ from 'lodash';
import { currentEnvironmentId, tableNameInEnvironment } from '@/TooljetDatabase/_stores/tjdbStore';
import { appendBranchParam } from '@/_helpers/active-branch';

// Constructed on first use, not at module load. These service modules are reachable from
// http-client's own import chain (http-client -> authentication.service -> '@/_helpers' -> ...
// -> the '@/_services' barrel), so a module-scope `new HttpClient()` can run while http-client
// is still initialising and has not exported the class yet.
let httpClient;
// Every TJDB request carries the active git branch as `?branch_id=`, the way apps and data sources do. The server
// resolves it (else the default branch) and git sync's schema guards read it.
const withBranch = (client) => ({
  get: (url, headers) => client.get(appendBranchParam(url), headers),
  post: (url, data, headers) => client.post(appendBranchParam(url), data, headers),
  put: (url, data, headers) => client.put(appendBranchParam(url), data, headers),
  patch: (url, data, headers) => client.patch(appendBranchParam(url), data, headers),
  delete: (url, data, headers) => client.delete(appendBranchParam(url), data, headers),
});
const getTooljetAdapter = () => (httpClient ??= withBranch(new HttpClient()));

// The ONLY way to address /tooljet-db/proxy/*. environment_id defaults to the ambient store
// selection - the same ambient-scope treatment HttpClient.request already gives tj-workspace-id
// (frontend/src/_helpers/http-client.js: `options.headers['tj-workspace-id'] = session?...`) - but
// callers that need a specific, non-selected environment (the CSV export modal's per-environment
// row counts and downloads) can override it explicitly via `environmentIdOverride`.
// When nothing is selected/overridden the param is omitted rather than thrown on: the App Builder's
// TJDB query editor (SelectBox.jsx, ToolJetDbOperations.jsx) calls these functions expecting no
// selection to be live, and the backend already defaults a missing environment_id to development.
// The store is a module-level singleton, not scoped to the TJDB admin route, so this only holds
// because TooljetDatabase/index.jsx resets it on unmount - see tjdbStore.js's `resetStore`.
function proxyUrl(tableId, query = '', environmentIdOverride) {
  const environmentId = environmentIdOverride ?? currentEnvironmentId();
  const envQuery = environmentId ? `environment_id=${environmentId}` : '';
  return `/tooljet-db/proxy/${tableId}?${[query, envQuery].filter(Boolean).join('&')}`;
}

function findOne(tableId, query = '', environmentIdOverride) {
  return getTooljetAdapter().get(proxyUrl(tableId, query, environmentIdOverride));
}

function findAll(organizationId) {
  return getTooljetAdapter().get(`/tooljet-db/organizations/${organizationId}/tables`);
}

async function getTablesLimit() {
  const headers = authHeader();
  const organizationId = headers['tj-workspace-id'];
  const res = await getTooljetAdapter().get(`/tooljet-db/tables/limits/${organizationId}`);
  return res;
}

async function getRowsLimit() {
  const headers = authHeader();
  const organizationId = headers['tj-workspace-id'];
  const res = await getTooljetAdapter().get(`/tooljet-db/rows/limits/${organizationId}`);
  return res;
}

function createTable(
  organizationId,
  tableName,
  columns,
  foreignKeyColumns,
  checkingValues = false,
  migrationName = ''
) {
  return getTooljetAdapter().post(`/tooljet-db/organizations/${organizationId}/table`, {
    table_name: tableName,
    columns,
    ...(checkingValues && { foreign_keys: foreignKeyColumns }),
    ...(migrationName && { migration_name: migrationName }),
  });
}

function viewTable(organizationId, tableName, environmentIdOverride) {
  const environmentId = environmentIdOverride ?? currentEnvironmentId();
  const query = environmentId ? `?environment_id=${environmentId}` : '';
  const name = tableNameInEnvironment(tableName, environmentId);
  return getTooljetAdapter().get(`/tooljet-db/organizations/${organizationId}/table/${name}${query}`);
}

function getTableMigrations(organizationId, tableId) {
  return getTooljetAdapter().get(`/tooljet-db/organizations/${organizationId}/table/${tableId}/migrations`);
}

function previewPromoteTable(organizationId, tableId, environmentId) {
  return getTooljetAdapter().get(
    `/tooljet-db/organizations/${organizationId}/table/${tableId}/promote/preview?environment_id=${environmentId}`
  );
}

function promoteTable(organizationId, tableId, environmentId) {
  return getTooljetAdapter().post(`/tooljet-db/organizations/${organizationId}/table/${tableId}/promote`, {
    environment_id: environmentId,
  });
}

// Bulk CSV upload resolves through the same environment-scoped relation as every other write:
// the selected environment rides as ?environment_id=, same as viewTable below. Omitting it would
// silently resolve to development while the user is viewing staging.
function bulkUpload(organizationId, tableName, file) {
  const environmentId = currentEnvironmentId();
  const query = environmentId ? `?environment_id=${environmentId}` : '';
  return getTooljetAdapter().post(
    `/tooljet-db/organizations/${organizationId}/table/${tableNameInEnvironment(tableName, environmentId)}/bulk-upload${query}`,
    file
  );
}

function sqlExecution(organizationId, tableId, body) {
  return getTooljetAdapter().post(`/tooljet-db/organizations/${organizationId}/table/${tableId}/sql`, body);
}

// A tracked migration step, unlike sqlExecution above (a one-off DML action against whatever
// environment is currently open). Runs against the table's own development relation.
function recordRawSqlMigration(organizationId, tableId, sql, refs = {}, name = '', description = '') {
  return getTooljetAdapter().post(`/tooljet-db/organizations/${organizationId}/table/${tableId}/migrations/sql`, {
    sql,
    refs,
    ...(name && { name }),
    ...(description && { description }),
  });
}

function createRow(tableId, data) {
  return getTooljetAdapter().post(proxyUrl(tableId), data);
}

function createColumn(
  organizationId,
  tableId,
  columnName,
  dataType,
  defaultValue,
  isNotNull,
  isUniqueConstraint,
  isCheckSerialType = false,
  checkingValues = false,
  foreignKeyArray,
  configurations = {},
  migrationName = ''
) {
  return getTooljetAdapter().post(`/tooljet-db/organizations/${organizationId}/table/${tableId}/column`, {
    column: {
      column_name: columnName,
      data_type: dataType,
      ...(!isCheckSerialType && { column_default: defaultValue }),
      constraints_type: {
        is_not_null: isNotNull,
        is_unique: isUniqueConstraint,
      },
      configurations,
    },
    ...(checkingValues && { foreign_keys: foreignKeyArray }),
    ...(migrationName && { migration_name: migrationName }),
  });
}

function updateTable(organizationId, tableName, columns) {
  return getTooljetAdapter().patch(`/tooljet-db/${organizationId}/perform`, {
    action: 'update_table',
    table_name: tableName,
    columns,
  });
}

function renameTable(organizationId, tableName, newTableName, data = [], migrationName = '') {
  let bodyData = deepClone(data);
  bodyData.forEach((obj) => {
    ['new_column', 'old_column'].forEach(function (key) {
      if (obj[key]?.data_type === 'serial') delete obj[key]?.column_default;
      delete obj[key]?.dataTypeDetails;
    });
  });
  return getTooljetAdapter().patch(`/tooljet-db/organizations/${organizationId}/table/${tableName}`, {
    table_name: tableName,
    ...(newTableName !== tableName && { new_table_name: newTableName }),
    columns: bodyData,
    ...(migrationName && { migration_name: migrationName }),
  });
}

function editForeignKey(organizationId, tableName, id, data = [], migrationName = '') {
  return getTooljetAdapter().put(`/tooljet-db/organizations/${organizationId}/table/${tableName}/foreignkey`, {
    foreign_key_id: id,
    foreign_keys: data,
    ...(migrationName && { migration_name: migrationName }),
  });
}

function createForeignKey(organizationId, tableName, data = [], migrationName = '') {
  return getTooljetAdapter().post(`/tooljet-db/organizations/${organizationId}/table/${tableName}/foreignkey`, {
    foreign_keys: data,
    ...(migrationName && { migration_name: migrationName }),
  });
}

function deleteForeignKey(organizationId, tableName, id, migrationName = '') {
  // migration_name rides the querystring, not the body - a body on DELETE has no defined HTTP
  // semantics and proxies/some clients drop it silently.
  const query = migrationName ? `?migration_name=${encodeURIComponent(migrationName)}` : '';
  return getTooljetAdapter().delete(
    `/tooljet-db/organizations/${organizationId}/table/${tableName}/foreignkey/${id}${query}`
  );
}

function updateRows(tableId, data, query = '') {
  return getTooljetAdapter().patch(proxyUrl(tableId, query), data);
}

// "Use the column default" for one cell: a PostgREST PATCH cannot say DEFAULT, so the server runs the UPDATE.
// Resolves with `{ result: { value } }`, the value the database stored.
function setCellToDefault(organizationId, tableId, body) {
  return getTooljetAdapter().post(`/tooljet-db/organizations/${organizationId}/table/${tableId}/rows/default`, body);
}

function updateColumn(organizationId, tableName, columns) {
  return getTooljetAdapter().patch(
    `/tooljet-db/organizations/${organizationId}/table/${tableName}/column`,
    columns,
    organizationId
  );
}

function deleteRows(tableId, query = '') {
  return getTooljetAdapter().delete(proxyUrl(tableId, query));
}

function deleteColumn(organizationId, tableName, columnName, migrationName = '') {
  // migration_name rides the querystring, not the body - a body on DELETE has no defined HTTP
  // semantics and proxies/some clients drop it silently.
  const query = migrationName ? `?migration_name=${encodeURIComponent(migrationName)}` : '';
  return getTooljetAdapter().delete(
    `/tooljet-db/organizations/${organizationId}/table/${tableName}/column/${columnName}${query}`
  );
}

function deleteTable(organizationId, tableName, migrationName = '') {
  // migration_name rides the querystring, not the body - a body on DELETE has no defined HTTP
  // semantics and proxies/some clients drop it silently.
  const query = migrationName ? `?migration_name=${encodeURIComponent(migrationName)}` : '';
  return getTooljetAdapter().delete(`/tooljet-db/organizations/${organizationId}/table/${tableName}${query}`);
}

// Deletes what a drop made in git left above development.
function deleteLeftoverTable(organizationId, tableId) {
  return getTooljetAdapter().delete(`/tooljet-db/organizations/${organizationId}/tables/${tableId}/leftover`);
}

function getTableDependents(organizationId, tableId) {
  return getTooljetAdapter().get(`/tooljet-db/organizations/${organizationId}/table/${tableId}/dependents`);
}

// Tables a query on the active branch names and the branch lacks.
function getMissingTables(organizationId) {
  return getTooljetAdapter().get(`/tooljet-db/organizations/${organizationId}/tables/missing`);
}

// Row count for one specific environment (not necessarily the selected one) - the proxy sets
// `Prefer: count=exact` server-side, so `limit=1` is enough to get an exact Content-Range without
// paying for the actual row payload.
async function getTableRowCount(tableId, environmentId) {
  const { headers, error } = await getTooljetAdapter().get(proxyUrl(tableId, 'limit=1', environmentId));
  if (error) return { count: null, error };
  const total = headers?.['content-range']?.split('/')?.[1];
  return { count: total ? Number(total) : null, error: null };
}

// CSV export bypasses tooljetAdapter: HttpClient.request always JSON.parses the response body,
// which throws on a CSV payload. Built the same way app.service.js's raw fetches are
// (config.apiUrl + authHeader(), credentials: 'include') - a plain <a download> can't carry the
// tj-workspace-id header, so it has to go through an authenticated request either way. Accept:
// text/csv is allowlisted on the proxy (Task 5) and makes PostgREST render CSV instead of JSON.
async function exportTableCsv(tableId, environmentId) {
  const response = await fetch(`${config.apiUrl}${appendBranchParam(proxyUrl(tableId, '', environmentId))}`, {
    method: 'GET',
    headers: { ...authHeader(), Accept: 'text/csv' },
    credentials: 'include',
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error((body?.message ?? response.statusText) || 'Failed to export table');
  }
  return response.blob();
}

export const tooljetDatabaseService = {
  findOne,
  findAll,
  viewTable,
  getTableMigrations,
  getTableDependents,
  getMissingTables,
  getTableRowCount,
  exportTableCsv,
  previewPromoteTable,
  promoteTable,
  createRow,
  createTable,
  createColumn,
  updateTable,
  updateRows,
  setCellToDefault,
  deleteRows,
  deleteColumn,
  deleteTable,
  deleteLeftoverTable,
  renameTable,
  getTablesLimit,
  getRowsLimit,
  bulkUpload,
  sqlExecution,
  recordRawSqlMigration,
  updateColumn,
  editForeignKey,
  createForeignKey,
  deleteForeignKey,
};
