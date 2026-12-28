import config from 'config';
import { authHeader, handleResponse } from '@/_helpers';
import { reportGitTables } from './gitTablesReport';

export const workspaceBranchesService = {
  list,
  create,
  switchBranch,
  deleteBranch,
  pushWorkspace,
  pullWorkspace,
  resolveConflicts,
  pullApp,
  pullModule,
  ensureAppDraft,
  checkForUpdates,
  listRemoteBranches,
  fetchPullRequests,
  getBranchReviewStatus,
  retryReviewStatus,
  getSaveGate,
  getEntityTags,
  getUncommittedStatus,
};

function list() {
  const requestOptions = { method: 'GET', headers: authHeader(), credentials: 'include' };
  return fetch(`${config.apiUrl}/workspace-branches`, requestOptions).then((response) =>
    handleResponse(response, false, null, true)
  );
}

function create(name, sourceBranchId, commitSha, appId, versionId, confirmImport, idempotencyKey) {
  const body = {
    name,
    ...(sourceBranchId && { sourceBranchId }),
    ...(commitSha && { commitSha }),
    ...(appId && { appId }),
    ...(versionId && { versionId }),
    ...(confirmImport && { confirmImport }),
  };
  const requestOptions = {
    method: 'POST',
    headers: { ...authHeader(), ...(idempotencyKey && { 'Idempotency-Key': idempotencyKey }) },
    credentials: 'include',
    body: JSON.stringify(body),
  };
  return fetch(`${config.apiUrl}/workspace-branches`, requestOptions).then(handleResponse);
}

function switchBranch(branchId, appId) {
  const requestOptions = {
    method: 'PUT',
    headers: authHeader(),
    credentials: 'include',
    ...(appId && { body: JSON.stringify({ appId }) }),
  };
  return fetch(`${config.apiUrl}/workspace-branches/${branchId}/activate`, requestOptions).then(handleResponse);
}

function deleteBranch(branchId) {
  const requestOptions = { method: 'DELETE', headers: authHeader(), credentials: 'include' };
  return fetch(`${config.apiUrl}/workspace-branches/${branchId}`, requestOptions).then(handleResponse);
}

function pushWorkspace(commitMessage, targetBranch, branchId, { deletionOnly, scope, onlyUnsyncedDatasources } = {}) {
  const body = {
    commitMessage,
    ...(targetBranch && { targetBranch }),
    ...(branchId && { branchId }),
    ...(deletionOnly && { deletionOnly }),
    ...(scope && { scope }),
    ...(onlyUnsyncedDatasources && { onlyUnsyncedDatasources }),
  };
  const requestOptions = {
    method: 'POST',
    headers: authHeader(),
    credentials: 'include',
    body: JSON.stringify(body),
  };
  return fetch(`${config.apiUrl}/workspace-branches/push`, requestOptions).then(handleResponse);
}

function pullWorkspace(sourceBranch, branchId, approvedTableDrops) {
  const body = {
    ...(sourceBranch && { sourceBranch }),
    ...(branchId && { branchId }),
    ...(approvedTableDrops?.length && { approvedTableDrops }),
  };
  const requestOptions = {
    method: 'POST',
    headers: authHeader(),
    credentials: 'include',
    ...(Object.keys(body).length > 0 && { body: JSON.stringify(body) }),
  };
  return fetch(`${config.apiUrl}/workspace-branches/pull`, requestOptions).then(handleResponse);
}

function resolveConflicts(resolutions, branchId) {
  const body = {
    resolutions,
    ...(branchId && { branchId }),
  };
  const requestOptions = {
    method: 'POST',
    headers: authHeader(),
    credentials: 'include',
    body: JSON.stringify(body),
  };
  return fetch(`${config.apiUrl}/workspace-branches/resolve-conflicts`, requestOptions).then(handleResponse);
}

function pullApp(appId, branchId, tagSha, tagName, tagDescription) {
  const body = {
    appId,
    ...(branchId && { branchId }),
    ...(tagSha && { tagSha }),
    ...(tagName && { tagName }),
    ...(tagDescription && { tagDescription }),
  };
  const requestOptions = {
    method: 'POST',
    headers: authHeader(),
    credentials: 'include',
    body: JSON.stringify(body),
  };
  return fetch(`${config.apiUrl}/workspace-branches/pull-app`, requestOptions)
    .then(handleResponse)
    .then(reportGitTables({ branchId }));
}

function pullModule(moduleId, tagSha, tagName, tagDescription, branchId) {
  const body = {
    moduleId,
    ...(branchId && { branchId }),
    ...(tagSha && { tagSha }),
    ...(tagName && { tagName }),
    ...(tagDescription && { tagDescription }),
  };
  const requestOptions = {
    method: 'POST',
    headers: authHeader(),
    credentials: 'include',
    body: JSON.stringify(body),
  };
  return fetch(`${config.apiUrl}/workspace-branches/pull-module`, requestOptions)
    .then(handleResponse)
    .then(reportGitTables({ branchId }));
}

function ensureAppDraft(appId, branchId, tagSha, tagName) {
  const body = {
    appId,
    ...(branchId && { branchId }),
    ...(tagSha && { tagSha }),
    ...(tagName && { tagName }),
  };
  const requestOptions = {
    method: 'POST',
    headers: authHeader(),
    credentials: 'include',
    body: JSON.stringify(body),
  };
  return fetch(`${config.apiUrl}/workspace-branches/ensure-draft`, requestOptions).then(handleResponse);
}

function checkForUpdates(branch) {
  const params = branch ? `?branch=${encodeURIComponent(branch)}` : '';
  const requestOptions = { method: 'GET', headers: authHeader(), credentials: 'include' };
  return fetch(`${config.apiUrl}/workspace-branches/check-updates${params}`, requestOptions).then(handleResponse);
}

function listRemoteBranches() {
  const requestOptions = { method: 'GET', headers: authHeader(), credentials: 'include' };
  return fetch(`${config.apiUrl}/workspace-branches/remote`, requestOptions).then(handleResponse);
}

function fetchPullRequests() {
  const requestOptions = { method: 'GET', headers: authHeader(), credentials: 'include' };
  return fetch(`${config.apiUrl}/workspace-branches/pull-requests`, requestOptions).then(handleResponse);
}

// The branch's pull request into the default branch and the review of each app on it.
// Whether a branch draft may be saved as a version now, and why not (the review gate's save check). Enterprise only.
function getSaveGate(appId, versionId) {
  const requestOptions = { method: 'GET', headers: authHeader(), credentials: 'include' };
  return fetch(
    `${config.apiUrl}/v2/apps/${encodeURIComponent(appId)}/versions/${encodeURIComponent(versionId)}/release-gate?action=save`,
    requestOptions
  ).then((response) => handleResponse(response, false, null, true));
}

function getBranchReviewStatus(branchId) {
  const requestOptions = { method: 'GET', headers: authHeader(), credentials: 'include' };
  return fetch(
    `${config.apiUrl}/workspace-branches/${encodeURIComponent(branchId)}/review-status`,
    requestOptions
  ).then(handleResponse);
}

// Posts ToolJet's approval status on the branch's pull request again (after its missing access is granted); read
// getBranchReviewStatus afterwards for the outcome.
function retryReviewStatus(branchId) {
  const requestOptions = { method: 'POST', headers: authHeader(), credentials: 'include' };
  return fetch(
    `${config.apiUrl}/workspace-branches/${encodeURIComponent(branchId)}/review-status/retry`,
    requestOptions
  ).then(handleResponse);
}

function getEntityTags(coRelationId) {
  const requestOptions = { method: 'GET', headers: authHeader(), credentials: 'include' };
  return fetch(
    `${config.apiUrl}/workspace-branches/entity-tags?coRelationId=${encodeURIComponent(coRelationId)}`,
    requestOptions
  ).then(handleResponse);
}

// Whether anything on the branch (apps, modules, workflows, data sources) is not yet in git.
function getUncommittedStatus(branchId) {
  const requestOptions = { method: 'GET', headers: authHeader(), credentials: 'include' };
  return fetch(
    `${config.apiUrl}/workspace-branches/${encodeURIComponent(branchId)}/uncommitted-status`,
    requestOptions
  ).then(handleResponse);
}
