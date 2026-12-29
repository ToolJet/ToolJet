import config from 'config';
import { authHeader, handleResponse } from '@/_helpers';
import { toLocalDayBoundary } from '@/_helpers/dateRange';
import { authenticationService } from '@/_services';
import { appendBranchParam } from '@/_helpers/active-branch';

export const workflowExecutionsService = {
  create,
  triggerEditor,
  getStatus,
  getWorkflowExecution,
  execute,
  all,
  enableWebhook,
  previewQueryNode,
  getPaginatedExecutions,
  getPaginatedNodes,
  trigger,
  streamSSE,
  terminate,
  getExecutionStates,
  getWorkspaceExecutions,
  getWorkspaceExecutionStates,
  getUpcomingRuns,
};

function previewQueryNode(queryId, appVersionId, nodeId, state = {}, environmentId) {
  const currentSession = authenticationService.currentSessionValue;
  const body = {
    appVersionId,
    userId: currentSession.current_user?.id,
    queryId,
    nodeId,
    state,
    appEnvId: environmentId,
  };
  const requestOptions = { method: 'POST', headers: authHeader(), body: JSON.stringify(body), credentials: 'include' };
  return fetch(`${config.apiUrl}/workflow_executions/previewQueryNode`, requestOptions).then(handleResponse);
}

function create(appVersionId, testJson, environmentId, extraProps = {}) {
  const { injectedState = {}, startNodeId } = extraProps;
  const currentSession = authenticationService.currentSessionValue;
  const body = {
    environmentId,
    appVersionId,
    userId: currentSession.current_user?.id,
    executeUsing: 'version',
    params: testJson,
    injectedState,
    startNodeId,
  };
  const requestOptions = { method: 'POST', headers: authHeader(), body: JSON.stringify(body), credentials: 'include' };
  return fetch(`${config.apiUrl}/workflow_executions`, requestOptions).then(handleResponse);
}

function getStatus(workflowExecutionId) {
  const requestOptions = { method: 'GET', headers: authHeader(), credentials: 'include' };
  return fetch(`${config.apiUrl}/workflow_executions/${workflowExecutionId}/status`, requestOptions).then(
    handleResponse
  );
}

function getWorkflowExecution(workflowExecutionId) {
  const requestOptions = { method: 'GET', headers: authHeader(), credentials: 'include' };
  return fetch(`${config.apiUrl}/workflow_executions/${workflowExecutionId}`, requestOptions).then(handleResponse);
}

function all(appVersionId) {
  const requestOptions = { method: 'GET', headers: authHeader(), credentials: 'include' };
  return fetch(`${config.apiUrl}/workflow_executions/all/${appVersionId}`, requestOptions).then(handleResponse);
}

function execute(workflowAppId, params, appId = undefined, environmentId) {
  const currentSession = authenticationService.currentSessionValue;
  const body = {
    appId: workflowAppId,
    app: appId,
    userId: currentSession.current_user?.id,
    executeUsing: 'app',
    params: Object.fromEntries(params.map((param) => [param.key, param.value])),
    environmentId,
  };
  const requestOptions = { method: 'POST', headers: authHeader(), body: JSON.stringify(body), credentials: 'include' };
  return fetch(`${config.apiUrl}/workflow_executions`, requestOptions).then(handleResponse);
}

function enableWebhook(appId, value) {
  const body = {
    isEnable: value,
  };
  const requestOptions = { method: 'PATCH', headers: authHeader(), body: JSON.stringify(body), credentials: 'include' };
  // Enablement is branch-scoped, so the write has to say which branch.
  return fetch(appendBranchParam(`${config.apiUrl}/v2/webhooks/workflows/${appId}`), requestOptions).then(
    handleResponse
  );
}

function getPaginatedExecutions(appVersionId, page = 1, perPage = 10, filter = null) {
  const requestOptions = { method: 'GET', headers: authHeader(), credentials: 'include' };
  const params = new URLSearchParams({ appVersionId, page, per_page: perPage });
  if (filter) params.set('filter', JSON.stringify(filter));
  return fetch(`${config.apiUrl}/workflow_executions?${params}`, requestOptions).then(handleResponse);
}

function getPaginatedNodes(executionId, page = 1, perPage = 20, type = null) {
  const requestOptions = { method: 'GET', headers: authHeader(), credentials: 'include' };
  const params = new URLSearchParams({ page, per_page: perPage });
  if (type) params.set('type', type);
  return fetch(`${config.apiUrl}/workflow_executions/${executionId}/nodes?${params}`, requestOptions).then(
    handleResponse
  );
}

// refreshCache (EE response cache): drop every cached response of the query, run, and cache this result.
function trigger(
  workflowAppId,
  params,
  environmentId,
  queryId,
  syncExecution = true,
  workflowVersionId = null,
  refreshCache = false
) {
  const currentSession = authenticationService.currentSessionValue;
  const body = {
    appId: workflowAppId,
    userId: currentSession.current_user?.id,
    executeUsing: 'app',
    params: Array.isArray(params)
      ? Object.fromEntries(params.filter((param) => param.key !== '').map((param) => [param.key, param.value]))
      : params || {},
    environmentId,
    queryId,
    syncExecution,
    ...(workflowVersionId ? { appVersionId: workflowVersionId } : {}),
    ...(refreshCache ? { cacheControl: 'refresh' } : {}),
  };
  const requestOptions = { method: 'POST', headers: authHeader(), body: JSON.stringify(body), credentials: 'include' };
  return fetch(`${config.apiUrl}/workflow_executions/${workflowAppId}/trigger`, requestOptions).then(handleResponse);
}

function triggerEditor(appVersionId, testJson, environmentId, extraProps = {}) {
  const { injectedState = {}, startNodeId } = extraProps;
  const currentSession = authenticationService.currentSessionValue;

  const body = {
    appVersionId: appVersionId,
    userId: currentSession.current_user?.id,
    executeUsing: 'version',
    params: testJson || {},
    environmentId,
    injectedState,
    startNodeId,
    syncExecution: true, // Workflow builder always runs synchronously
  };

  const requestOptions = {
    method: 'POST',
    headers: authHeader(),
    body: JSON.stringify(body),
    credentials: 'include',
  };

  // Use appVersionId in URL path for trigger endpoint
  return fetch(`${config.apiUrl}/workflow_executions/${appVersionId}/trigger`, requestOptions).then(handleResponse);
}

function terminate(executionId) {
  const requestOptions = { method: 'DELETE', headers: authHeader(), credentials: 'include' };
  return fetch(`${config.apiUrl}/workflow_executions/${executionId}/terminate`, requestOptions).then(handleResponse);
}

function streamSSE(workflowExecutionId) {
  // EventSource sends the auth cookie (withCredentials) but cannot set the tj-workspace-id header,
  // so the active workspace rides as a query param; WorkflowSseAuthGuard promotes it to the header.
  const currentSession = authenticationService.currentSessionValue;
  const workspaceId = currentSession?.current_organization_id;
  const url = new URL(`${config.apiUrl}/workflow_executions/${workflowExecutionId}/stream`, window.location.origin);
  if (workspaceId) url.searchParams.set('tj-workspace-id', workspaceId);
  return new EventSource(url.toString(), {
    withCredentials: true,
  });
}

function getExecutionStates(appVersionId, executionIds) {
  const requestOptions = {
    method: 'POST',
    headers: authHeader(),
    body: JSON.stringify({ executionIds }),
    credentials: 'include',
  };
  return fetch(`${config.apiUrl}/workflow_executions/states?appVersionId=${appVersionId}`, requestOptions).then(
    handleResponse
  );
}

function getWorkspaceExecutions(filters = {}, page = 1, perPage = 15, signal) {
  const params = new URLSearchParams();
  params.set('page', page);
  params.set('per_page', perPage);
  (filters.statuses || []).forEach((status) => params.append('status', status));
  (filters.triggers || []).forEach((trigger) => params.append('trigger', trigger));
  if (filters.appId) params.set('app_id', filters.appId);
  if (filters.folderId) params.set('folder_id', filters.folderId);
  if (filters.environmentId) params.set('environment_id', filters.environmentId);
  if (filters.from) params.set('from', toLocalDayBoundary(filters.from, 'start'));
  if (filters.to) params.set('to', toLocalDayBoundary(filters.to, 'end'));

  const requestOptions = { method: 'GET', headers: authHeader(), credentials: 'include', signal };
  return fetch(`${config.apiUrl}/workflow_executions/workspace?${params.toString()}`, requestOptions).then(
    handleResponse
  );
}

function getWorkspaceExecutionStates(executionIds, signal) {
  const requestOptions = {
    method: 'POST',
    headers: { ...authHeader(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ executionIds }),
    credentials: 'include',
    signal,
  };
  return fetch(`${config.apiUrl}/workflow_executions/workspace/states`, requestOptions).then(handleResponse);
}

// Scope selectors only: status/trigger/date do not apply to future runs.
function getUpcomingRuns(filters = {}, signal) {
  const params = new URLSearchParams();
  if (filters.environmentId) params.set('environment_id', filters.environmentId);
  if (filters.appId) params.set('app_id', filters.appId);
  if (filters.folderId) params.set('folder_id', filters.folderId);

  const requestOptions = { method: 'GET', headers: authHeader(), credentials: 'include', signal };
  return fetch(`${config.apiUrl}/workflow_executions/workspace/upcoming?${params.toString()}`, requestOptions).then(
    handleResponse
  );
}
