import config from 'config';
import { authHeader, handleResponse } from '@/_helpers';
import { appendBranchParam } from '@/_helpers/active-branch';

export const appVersionService = {
  getSnapshotDefinition,
  getAll,
  getOne,
  getAppVersionData,
  getModuleVersionData,
  create,
  del,
  save,
  promoteEnvironment,
  getMissingTablesForPromote,
  autoSaveApp,
  saveAppVersionEventHandlers,
  createAppVersionEventHandler,
  bulkCreateAppVersionEventHandlers,
  deleteAppVersionEventHandler,
  clonePage,
  findAllEventsWithSourceId,
  cloneGroup,
  createDraftVersion,
};

// `parentAppId`, threaded through getAll/getModuleVersionData below, lets the backend
// grant view access to a module when the requester has no direct module permission but
// is embedding it in an app they can edit (see FeatureAbilityFactory.defineAbilityFor).
function getAll(appId, parentAppId, includeDefaultBranchVersions, includeAllBranchVersions) {
  const requestOptions = { method: 'GET', headers: authHeader(), credentials: 'include' };
  const params = new URLSearchParams();
  if (parentAppId) params.set('parentAppId', parentAppId);
  // Opt-in: on a feature branch the backend otherwise returns only that branch's rows, which
  // is the contract the workflow editor's version manager depends on.
  if (includeDefaultBranchVersions) params.set('includeDefaultBranchVersions', 'true');
  // Read-only comparison between branches: the drafts of every branch, not only the current one.
  if (includeAllBranchVersions) params.set('includeAllBranchVersions', 'true');
  const query = params.toString() ? `?${params.toString()}` : '';
  return fetch(appendBranchParam(`${config.apiUrl}/apps/${appId}/versions${query}`), requestOptions).then(
    handleResponse
  );
}

function getOne(appId, versionId) {
  const requestOptions = { method: 'GET', headers: authHeader(), credentials: 'include' };
  return fetch(`${config.apiUrl}/apps/${appId}/versions/${versionId}`, requestOptions).then(handleResponse);
}

function promoteEnvironment(appId, versionId, currentEnvironmentId) {
  const requestOptions = {
    method: 'PUT',
    headers: authHeader(),
    credentials: 'include',
    body: JSON.stringify({ currentEnvironmentId }),
  };
  return fetch(`${config.apiUrl}/v2/apps/${appId}/versions/${versionId}/promote`, requestOptions).then(handleResponse);
}
// The ToolJet Database tables the version uses that the next environment does not have yet.
function getMissingTablesForPromote(appId, versionId) {
  const requestOptions = { method: 'GET', headers: authHeader(), credentials: 'include' };
  return fetch(`${config.apiUrl}/v2/apps/${appId}/versions/${versionId}/promote/missing-tables`, requestOptions).then(
    handleResponse
  );
}
// The definition of a version as of a point in app history (before an AI turn), shaped like
// getAppVersionData's, for rendering it read-only in the compare view.
function getSnapshotDefinition(appId, versionId, snapshotId) {
  const requestOptions = { method: 'GET', headers: authHeader(), credentials: 'include' };
  return fetch(
    `${config.apiUrl}/v2/apps/${appId}/versions/${versionId}/snapshots/${snapshotId}/definition`,
    requestOptions
  ).then(handleResponse);
}

function getAppVersionData(appId, versionId, mode) {
  const requestOptions = { method: 'GET', headers: authHeader(), credentials: 'include' };
  return fetch(
    appendBranchParam(`${config.apiUrl}/v2/apps/${appId}/versions/${versionId}?mode=${mode}`),
    requestOptions
  ).then(handleResponse);
}

// `releasedOnly`: the released-app viewer asks an unpinned module for its released version, which is the one its
// queries are authorized for. An explicit pin, the editor and previews leave it off.
function getModuleVersionData(coRelationId, moduleReferenceId, mode, parentAppId, releasedOnly = false) {
  const requestOptions = { method: 'GET', headers: authHeader(), credentials: 'include' };
  // `ref` is the version's module_reference_id (uuid). Empty/missing → unpinned;
  // server resolver returns the latest non-stub on the consumer's branch.
  const refParam = moduleReferenceId ? `&ref=${encodeURIComponent(moduleReferenceId)}` : '';
  const parentAppParam = parentAppId ? `&parentAppId=${encodeURIComponent(parentAppId)}` : '';
  const releasedOnlyParam = releasedOnly ? '&releasedOnly=true' : '';
  return fetch(
    appendBranchParam(
      `${config.apiUrl}/v2/apps/module/by-correlation/${coRelationId}/version?mode=${mode}${refParam}${parentAppParam}${releasedOnlyParam}`
    ),
    requestOptions
  ).then(handleResponse);
}

function create(
  appId,
  versionName,
  versionDescription,
  versionFromId,
  currentEnvironmentId,
  versionType = 'version',
  replace = false,
  idempotencyKey
) {
  const body = {
    versionName,
    versionDescription,
    versionFromId,
    environmentId: currentEnvironmentId,
    versionType,
  };
  // Git single-branch: replace the existing single draft with a fresh one cloned from versionFromId.
  if (replace) {
    body.replace = true;
  }

  const requestOptions = {
    method: 'POST',
    headers: { ...authHeader(), ...(idempotencyKey && { 'Idempotency-Key': idempotencyKey }) },
    credentials: 'include',
    body: JSON.stringify(body),
  };
  return fetch(appendBranchParam(`${config.apiUrl}/apps/${appId}/versions`), requestOptions).then(handleResponse);
}

function createDraftVersion(appId, versionFromId, environmentId, versionDescription = '', replace = false) {
  const body = {
    versionFromId,
    environmentId,
  };
  if (versionDescription) {
    body.versionDescription = versionDescription;
  }
  // Git single-branch: replace the existing single draft with a fresh one cloned from versionFromId.
  if (replace) {
    body.replace = true;
  }

  const requestOptions = {
    method: 'POST',
    headers: authHeader(),
    credentials: 'include',
    body: JSON.stringify(body),
  };
  return fetch(appendBranchParam(`${config.apiUrl}/apps/${appId}/draft-versions`), requestOptions).then(handleResponse);
}

function del(appId, versionId) {
  const requestOptions = {
    method: 'DELETE',
    headers: authHeader(),
    credentials: 'include',
  };
  return fetch(`${config.apiUrl}/apps/${appId}/versions/${versionId}`, requestOptions).then(handleResponse);
}

function save(appId, versionId, values, isUserSwitchedVersion = false) {
  const body = { is_user_switched_version: isUserSwitchedVersion };
  if (values.definition) body['definition'] = values.definition;
  if (values.name) body['name'] = values.name;
  if (values.diff) body['app_diff'] = values.diff;
  if (values.description !== undefined && values.description !== null) body['description'] = values.description;
  if (values.status) body['status'] = values.status;

  const requestOptions = {
    method: 'PUT',
    headers: authHeader(),
    credentials: 'include',
    body: JSON.stringify(body),
  };
  return fetch(`${config.apiUrl}/v2/apps/${appId}/versions/${versionId}`, requestOptions).then(handleResponse);
}

function autoSaveApp(
  appId,
  versionId,
  diff,
  type,
  pageId,
  operation,
  isUserSwitchedVersion = false,
  isComponentCutProcess = false
) {
  const OPERATION = {
    create: 'POST',
    update: 'PUT',
    delete: 'DELETE',
  };

  const bodyMappings = {
    pages: {
      create: { ...diff },
      delete: { ...diff },
    },
    global_settings: {
      update: { ...diff },
    },
    page_settings: {
      update: { ...diff },
    },
  };

  const body = !type
    ? { ...diff }
    : bodyMappings[type]?.[operation] || {
        is_user_switched_version: isUserSwitchedVersion,
        pageId,
        diff,
      };

  if (type === 'components' && operation === 'delete' && isComponentCutProcess) {
    body['is_component_cut'] = true;
  }

  const requestOptions = {
    method: OPERATION[operation],
    headers: authHeader(),
    credentials: 'include',
    body: JSON.stringify(body),
  };
  const url = `${config.apiUrl}/v2/apps/${appId}/versions/${versionId}/${type ?? ''}`;

  return fetch(url, requestOptions).then(handleResponse);
}

function saveAppVersionEventHandlers(appId, versionId, events, updateType = 'update') {
  const body = {
    events,
    updateType,
  };

  const requestOptions = {
    method: 'PUT',
    headers: authHeader(),
    credentials: 'include',
    body: JSON.stringify(body),
  };
  return fetch(`${config.apiUrl}/v2/apps/${appId}/versions/${versionId}/events`, requestOptions).then(handleResponse);
}

function createAppVersionEventHandler(appId, versionId, event) {
  const body = {
    ...event,
  };

  const requestOptions = {
    method: 'POST',
    headers: authHeader(),
    credentials: 'include',
    body: JSON.stringify(body),
  };
  return fetch(`${config.apiUrl}/v2/apps/${appId}/versions/${versionId}/events`, requestOptions).then(handleResponse);
}

function bulkCreateAppVersionEventHandlers(appId, versionId, events) {
  const body = {
    events,
  };

  const requestOptions = {
    method: 'POST',
    headers: authHeader(),
    credentials: 'include',
    body: JSON.stringify(body),
  };
  return fetch(`${config.apiUrl}/v2/apps/${appId}/versions/${versionId}/events/bulk`, requestOptions).then(
    handleResponse
  );
}

function deleteAppVersionEventHandler(appId, versionId, eventId) {
  const requestOptions = {
    method: 'DELETE',
    headers: authHeader(),
    credentials: 'include',
  };
  return fetch(`${config.apiUrl}/v2/apps/${appId}/versions/${versionId}/events/${eventId}`, requestOptions).then(
    handleResponse
  );
}

function clonePage(appId, versionId, pageId) {
  const requestOptions = {
    method: 'POST',
    headers: authHeader(),
    credentials: 'include',
  };
  return fetch(`${config.apiUrl}/v2/apps/${appId}/versions/${versionId}/pages/${pageId}/clone`, requestOptions).then(
    handleResponse
  );
}

function cloneGroup(appId, versionId, pageId) {
  const requestOptions = {
    method: 'POST',
    headers: authHeader(),
    credentials: 'include',
  };
  return fetch(
    `${config.apiUrl}/v2/apps/${appId}/versions/${versionId}/pages/${pageId}/clone-group`,
    requestOptions
  ).then(handleResponse);
}

function findAllEventsWithSourceId(appId, versionId, sourceId = undefined) {
  const requestOptions = {
    method: 'GET',
    headers: authHeader(),
    credentials: 'include',
  };

  return fetch(
    `${config.apiUrl}/v2/apps/${appId}/versions/${versionId}/events${sourceId ? `?sourceId=${sourceId}` : ''}
  `,
    requestOptions
  ).then(handleResponse);
}
