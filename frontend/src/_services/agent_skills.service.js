import config from 'config';
import { authHeader, handleResponse } from '@/_helpers';

const base = () => `${config.apiUrl}/agent-skills`;
const read = (signal) => ({ method: 'GET', headers: authHeader(), credentials: 'include', signal });
const write = (method, body) => ({
  method,
  headers: { ...authHeader(), 'Content-Type': 'application/json' },
  credentials: 'include',
  body: JSON.stringify(body),
});

export const agentSkillsService = {
  list: (signal) => fetch(base(), read(signal)).then(handleResponse),
  get: (id) => fetch(`${base()}/${id}`, read()).then(handleResponse),
  create: (body) => fetch(base(), write('POST', body)).then(handleResponse),
  update: (id, body) => fetch(`${base()}/${id}`, write('PATCH', body)).then(handleResponse),
  remove: (id) =>
    fetch(`${base()}/${id}`, { method: 'DELETE', headers: authHeader(), credentials: 'include' }).then(handleResponse),
  usages: (id) => fetch(`${base()}/${id}/usages`, read()).then(handleResponse),
};
