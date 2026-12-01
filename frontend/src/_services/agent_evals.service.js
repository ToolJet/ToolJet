import config from 'config';
import { authHeader, handleResponse } from '@/_helpers';

const base = () => `${config.apiUrl}/agent-eval-suites`;
const read = (signal) => ({ method: 'GET', headers: authHeader(), credentials: 'include', signal });
const write = (method, body) => ({
  method,
  headers: { ...authHeader(), 'Content-Type': 'application/json' },
  credentials: 'include',
  body: JSON.stringify(body ?? {}),
});
const del = () => ({ method: 'DELETE', headers: authHeader(), credentials: 'include' });

// Rejections come from handleResponse as { error, data, statusCode }; the import 400 keeps its `errors` list in `data`.
export const agentEvalsService = {
  list: (signal) => fetch(base(), read(signal)).then(handleResponse),
  get: (id) => fetch(`${base()}/${id}`, read()).then(handleResponse),
  create: (body) => fetch(base(), write('POST', body)).then(handleResponse),
  update: (id, body) => fetch(`${base()}/${id}`, write('PATCH', body)).then(handleResponse),
  remove: (id) => fetch(`${base()}/${id}`, del()).then(handleResponse),
  target: (id) => fetch(`${base()}/${id}/target`, read()).then(handleResponse),
  listCases: (id, signal) => fetch(`${base()}/${id}/cases`, read(signal)).then(handleResponse),
  createCase: (id, body) => fetch(`${base()}/${id}/cases`, write('POST', body)).then(handleResponse),
  updateCase: (id, caseId, body) => fetch(`${base()}/${id}/cases/${caseId}`, write('PATCH', body)).then(handleResponse),
  removeCase: (id, caseId) => fetch(`${base()}/${id}/cases/${caseId}`, del()).then(handleResponse),
  importCases: (id, body) => fetch(`${base()}/${id}/cases/import`, write('POST', body)).then(handleResponse),
  startRun: (id, body) => fetch(`${base()}/${id}/runs`, write('POST', body)).then(handleResponse),
  listRuns: (id, signal) => fetch(`${base()}/${id}/runs`, read(signal)).then(handleResponse),
  getRun: (id, runId, signal) => fetch(`${base()}/${id}/runs/${runId}`, read(signal)).then(handleResponse),
  cancelRun: (id, runId) => fetch(`${base()}/${id}/runs/${runId}/cancel`, write('POST')).then(handleResponse),
  workflowAgentNodes: (workflowId, signal) =>
    fetch(`${base()}/workflows/${workflowId}/agent-nodes`, read(signal)).then(handleResponse),
  modelSources: (signal) => fetch(`${base()}/model-sources`, read(signal)).then(handleResponse),
};
