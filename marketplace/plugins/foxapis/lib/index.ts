import { QueryError, QueryResult, QueryService, ConnectionTestResult } from '@tooljet-marketplace/common';
import nodeFetch from 'node-fetch';
import { SourceOptions, QueryOptions, Operation } from './types';

export const API = 'https://api.foxapis.com';

type Spec = { method: 'GET' | 'POST'; path: string; fields: string[]; numbers: string[]; required: string[] };

const SPECS: Record<string, Spec> = {
  [Operation.ListRaises]: {
    method: 'GET',
    path: '/v1/raises/form-d/list',
    fields: ['state', 'industry', 'amount_min', 'amount_max', 'date_from', 'date_to', 'limit', 'after'],
    numbers: ['amount_min', 'amount_max', 'limit'],
    required: [],
  },
  [Operation.ListLayoffs]: {
    method: 'GET',
    path: '/v1/layoffs/list',
    fields: ['state', 'company', 'date_from', 'date_to', 'min_employees', 'limit', 'after'],
    numbers: ['min_employees', 'limit'],
    required: [],
  },
  [Operation.ExecutiveChanges]: {
    method: 'POST',
    path: '/v1/executive_changes',
    fields: ['company', 'cik', 'filed_from', 'page', 'page_size'],
    numbers: ['cik', 'page', 'page_size'],
    required: [],
  },
  [Operation.SearchCompanies]: {
    method: 'GET',
    path: '/v1/companies/search',
    fields: ['q', 'page_size'],
    numbers: ['page_size'],
    required: ['q'],
  },
  [Operation.ContractAwards]: {
    method: 'POST',
    path: '/v1/contracts/award',
    fields: ['company', 'page', 'page_size'],
    numbers: ['page', 'page_size'],
    required: ['company'],
  },
};

export function buildParams(spec: Spec, queryOptions: QueryOptions): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const field of spec.fields) {
    const raw = queryOptions[field];
    if (raw === undefined || raw === null || String(raw).trim() === '') continue;
    if (spec.numbers.includes(field)) {
      const n = Number(raw);
      if (!Number.isFinite(n)) throw new QueryError('Query could not be completed', `${field} must be a number`, {});
      out[field] = n;
    } else {
      out[field] = String(raw).trim();
    }
  }
  for (const field of spec.required) {
    if (out[field] === undefined) throw new QueryError('Query could not be completed', `${field} is required`, {});
  }
  return out;
}

async function request(
  apiKey: string,
  spec: Spec,
  params: Record<string, string | number>,
  doFetch: any = nodeFetch
): Promise<any> {
  if (!apiKey) throw new QueryError('Missing credentials', 'Enter your FoxAPIs key.', {});
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    Accept: 'application/json',
    'User-Agent': 'tooljet-foxapis/1.0.0',
  };
  let url = API + spec.path;
  const init: any = { method: spec.method, headers };
  if (spec.method === 'GET') {
    const qs = Object.keys(params)
      .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(params[k]))}`)
      .join('&');
    if (qs) url += `?${qs}`;
  } else {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(params);
  }
  // Redirects must not carry the key anywhere else.
  init.redirect = 'error';
  const res = await doFetch(url, init);
  const text = await res.text();
  if (!res.ok) {
    let detail = text.slice(0, 300);
    try {
      const j = JSON.parse(text);
      const d = j.detail || j.error || j.message;
      if (d) detail = typeof d === 'string' ? d : JSON.stringify(d).slice(0, 300);
    } catch (e) {
      // keep the text
    }
    throw new QueryError('Query could not be completed', `FoxAPIs ${res.status}: ${detail}`, { status: res.status });
  }
  return JSON.parse(text);
}

/**
 * FoxAPIs: verified, sourced answers, every claim cited. Each row carries its source link.
 */
export default class Foxapis implements QueryService {
  // Replaceable in tests.
  fetchImpl: any = nodeFetch;

  async run(sourceOptions: SourceOptions, queryOptions: QueryOptions, _dataSourceId?: string): Promise<QueryResult> {
    const spec = SPECS[queryOptions.operation];
    if (!spec) throw new QueryError('Query could not be completed', 'Invalid operation', {});
    const params = buildParams(spec, queryOptions);
    const data = await request(sourceOptions.api_key, spec, params, this.fetchImpl);
    return { status: 'ok', data };
  }

  async testConnection(sourceOptions: SourceOptions): Promise<ConnectionTestResult> {
    try {
      // A name that matches nothing: the key is checked and nothing is charged when no row comes back.
      await request(
        sourceOptions.api_key,
        SPECS[Operation.SearchCompanies],
        { q: 'zzzz-foxapis-connection-test', page_size: 1 },
        this.fetchImpl
      );
      return { status: 'ok' };
    } catch (error) {
      throw new QueryError('Connection could not be established', error?.description || error?.message, {});
    }
  }
}
