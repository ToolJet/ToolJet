import config from 'config';
import { authHeader, handleResponse } from '@/_helpers';
import { appendBranchParam } from '@/_helpers/active-branch';

export const customTemplateService = {
  list,
  create,
  update,
  remove,
  deploy,
  defaultAppName,
  findDependentPlugins,
};

const url = (path = '') => `${config.apiUrl}/custom_templates${path}`;
const request = (method, body) => ({
  method,
  headers: authHeader(),
  credentials: 'include',
  ...(body && { body: JSON.stringify(body) }),
});

function list() {
  return fetch(url(), request('GET')).then(handleResponse);
}

/** body: { app_id, version_id, name, description?, category?, visibility, include_tjdb_schema } */
function create(body) {
  return fetch(url(), request('POST', body)).then(handleResponse);
}

/** body: { app_id, version_id, name?, description?, category?, include_tjdb_schema } */
function update(id, body) {
  return fetch(url(`/${encodeURIComponent(id)}`), request('PUT', body)).then(handleResponse);
}

function remove(id) {
  return fetch(url(`/${encodeURIComponent(id)}`), request('DELETE')).then((response) => {
    if (response.ok) return null;
    return handleResponse(response);
  });
}

function deploy(id, appName, dependentPlugins = [], shouldAutoImportPlugin = false, branchId = null) {
  const body = { appName, dependentPlugins, shouldAutoImportPlugin };
  return fetch(appendBranchParam(url(`/${encodeURIComponent(id)}/apps`), branchId), request('POST', body)).then(
    handleResponse
  );
}

function defaultAppName(id, branchId = null) {
  const query = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
  return fetch(url(`/${encodeURIComponent(id)}/default-name${query}`), request('GET')).then(handleResponse);
}

function findDependentPlugins(id) {
  return fetch(url(`/${encodeURIComponent(id)}/plugins`), request('GET')).then(handleResponse);
}
