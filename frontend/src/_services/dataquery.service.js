import config from 'config';
import { authHeader, handleResponse } from '@/_helpers';
import { getActiveBranchId } from '@/_helpers/active-branch';
import { getPreviewQueryParams } from '@/_helpers/routes';

export const dataqueryService = {
  create,
  getAll,
  run,
  streamUrl,
  runLibrary,
  getLibraryDefinition,
  addToLibrary,
  update,
  del,
  preview,
  changeQueryDataSource,
  updateStatus,
  bulkUpdateQueryOptions,
  createWorkflowQuery,
  invoke,
  clearResponseCache,
};

// EE only: invalidates every cached response of the query without running it.
function clearResponseCache(queryId, versionId) {
  const requestOptions = { method: 'POST', headers: authHeader(), credentials: 'include' };
  return fetch(`${config.apiUrl}/data-queries/${queryId}/versions/${versionId}/cache/clear`, requestOptions).then(
    handleResponse
  );
}

function getAll(appVersionId, mode) {
  const requestOptions = { method: 'GET', headers: authHeader(), credentials: 'include' };
  return fetch(`${config.apiUrl}/data-queries/${appVersionId}?mode=${mode}`, requestOptions).then(handleResponse);
}

function create(app_id, app_version_id, name, kind, options, data_source_id, plugin_id, folder_id) {
  const body = {
    app_id,
    app_version_id,
    name,
    kind,
    options,
    data_source_id,
    plugin_id,
    ...(folder_id ? { folder_id } : {}),
  };

  const requestOptions = { method: 'POST', headers: authHeader(), credentials: 'include', body: JSON.stringify(body) };
  return fetch(
    `${config.apiUrl}/data-queries/data-sources/${data_source_id}/versions/${app_version_id}`,
    requestOptions
  ).then(handleResponse);
}

function createWorkflowQuery(app_id, app_version_id, name, kind, options, data_source_id, plugin_id) {
  const body = {
    app_id,
    app_version_id,
    name,
    kind,
    options,
    data_source_id,
    plugin_id,
  };

  const requestOptions = { method: 'POST', headers: authHeader(), credentials: 'include', body: JSON.stringify(body) };
  return fetch(`${config.apiUrl}/data-queries/workflow-node`, requestOptions).then(handleResponse);
}

function update(id, versionId, name, options, dataSourceId) {
  const body = {
    options,
    name,
    data_source_id: dataSourceId,
  };

  const requestOptions = { method: 'PATCH', headers: authHeader(), credentials: 'include', body: JSON.stringify(body) };
  return fetch(`${config.apiUrl}/data-queries/${id}/versions/${versionId}`, requestOptions).then(handleResponse);
}

function bulkUpdateQueryOptions(queryOptions, appVersionId) {
  const body = {
    data_queries_options: queryOptions,
    app_version_id: appVersionId,
  };

  const requestOptions = { method: 'PATCH', headers: authHeader(), credentials: 'include', body: JSON.stringify(body) };

  return fetch(`${config.apiUrl}/data-queries/`, requestOptions).then(handleResponse);
}

function updateStatus(id, status) {
  const body = {
    status,
  };

  const requestOptions = { method: 'PUT', headers: authHeader(), credentials: 'include', body: JSON.stringify(body) };
  return fetch(`${config.apiUrl}/data-queries/${id}/status`, requestOptions).then(handleResponse);
}

function del(id, versionId) {
  const requestOptions = { method: 'DELETE', headers: authHeader(), credentials: 'include' };
  return fetch(`${config.apiUrl}/data-queries/${id}/versions/${versionId}`, requestOptions).then(handleResponse);
}

// refreshCache (EE response cache): drop every cached response of the query, run it, and cache this result.
function run(queryId, resolvedOptions, options, versionId, environmentId, mode, signal, refreshCache = false) {
  const body = {
    resolvedOptions: resolvedOptions,
    options: options,
    ...(refreshCache ? { cacheControl: 'refresh' } : {}),
  };
  // Rendering a point in app history: the server runs the query as it was then, without saving.
  const { snapshot } = getPreviewQueryParams();
  if (snapshot && window.location.pathname.includes('/applications/')) body.snapshotId = snapshot;

  let url = `${config.apiUrl}/data-queries/${queryId}/versions/${versionId}/run${
    environmentId && environmentId !== 'undefined' ? `/${environmentId}` : ''
  }?mode=${mode}`;

  //For public/released apps
  if (!environmentId || !versionId) {
    url = `${config.apiUrl}/data-queries/${queryId}/run`;
  }

  const requestOptions = {
    method: 'POST',
    headers: authHeader(),
    credentials: 'include',
    body: JSON.stringify(body),
    signal,
  };
  return fetch(url, requestOptions).then(handleResponse);
}

// Live queries: same routing as run (editor route with an environment, released/public viewer route without).
function streamUrl(queryId, versionId, environmentId, mode) {
  if (!versionId || !environmentId || environmentId === 'undefined') {
    return `${config.apiUrl}/data-queries/${queryId}/stream`;
  }
  return `${config.apiUrl}/data-queries/${queryId}/versions/${versionId}/stream/${environmentId}?mode=${mode}`;
}

// The editor runs in the selected environment (with its access check); public/released apps use the viewer route.
function runLibrary(queryId, { inputs } = {}, versionId, environmentId, signal) {
  const url =
    versionId && environmentId && environmentId !== 'undefined'
      ? `${config.apiUrl}/data-queries/${queryId}/versions/${versionId}/run-library/${environmentId}`
      : `${config.apiUrl}/data-queries/${queryId}/run-library`;
  const requestOptions = {
    method: 'POST',
    headers: authHeader(),
    credentials: 'include',
    body: JSON.stringify({ inputs: inputs ?? {} }),
    signal,
  };
  return fetch(url, requestOptions).then(handleResponse);
}

function getLibraryDefinition(queryId, signal) {
  const requestOptions = {
    method: 'POST',
    headers: authHeader(),
    credentials: 'include',
    body: JSON.stringify({}),
    signal,
  };
  return fetch(`${config.apiUrl}/data-queries/${queryId}/library-definition`, requestOptions).then(handleResponse);
}

function addToLibrary(queryId, versionId, { name, sourceOptions, libraryOptions, inputs }) {
  const requestOptions = {
    method: 'POST',
    headers: authHeader(),
    credentials: 'include',
    body: JSON.stringify({ name, sourceOptions, libraryOptions, inputs }),
  };
  return fetch(`${config.apiUrl}/data-queries/${queryId}/versions/${versionId}/add-to-library`, requestOptions).then(
    handleResponse
  );
}

function preview(query, options, versionId, environmentId, signal) {
  const body = {
    query,
    options: options,
    app_version_id: versionId,
  };

  const requestOptions = {
    method: 'POST',
    headers: authHeader(),
    credentials: 'include',
    body: JSON.stringify(body),
    signal,
  };
  return fetch(
    `${config.apiUrl}/data-queries/${query?.id}/versions/${versionId}/preview${
      environmentId && environmentId !== 'undefined' ? `/${environmentId}` : ''
    }`,
    requestOptions
  ).then(handleResponse);
}

function changeQueryDataSource(id, dataSourceId, versionId, type, kind) {
  const body = {
    data_source_id: dataSourceId,
    type,
    kind,
  };
  const requestOptions = { method: 'PUT', headers: authHeader(), body: JSON.stringify(body), credentials: 'include' };
  return fetch(`${config.apiUrl}/data-queries/${id}/versions/${versionId}/data-source`, requestOptions).then(
    handleResponse
  );
}

function invoke(dataSourceId, methodName, environmentId, args, resolvedOptions) {
  const body = {
    method: methodName,
    environmentId: environmentId,
    args: args,
    ...(resolvedOptions ? { resolvedOptions } : {}),
  };

  let url = `${config.apiUrl}/data-sources/${dataSourceId}/invoke`;
  const branchId = getActiveBranchId();
  if (branchId) {
    url += `?branch_id=${branchId}`;
  }

  const requestOptions = {
    method: 'POST',
    headers: authHeader(),
    credentials: 'include',
    body: JSON.stringify(body),
  };
  return fetch(url, requestOptions).then(handleResponse);
}

export function getAllTablesForADataSource(dataSourceId, environmentId) {
  const requestOptions = { method: 'GET', headers: authHeader(), credentials: 'include' };
  let url = `${config.apiUrl}/data-queries/${dataSourceId}/list-tables/${environmentId}`;
  const branchId = getActiveBranchId();
  if (branchId) {
    url += `?branch_id=${branchId}`;
  }
  return fetch(url, requestOptions).then(handleResponse);
}
