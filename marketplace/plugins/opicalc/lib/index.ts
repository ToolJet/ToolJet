import { ConnectionTestResult, QueryError, QueryResult, QueryService } from '@tooljet-marketplace/common';
import { SourceOptions, QueryOptions } from './types';

const API_BASE = 'https://www.opicalc.com/api/v1';

export default class OpiCalc implements QueryService {
  private async request(source: SourceOptions, path: string, params: Record<string, string> = {}): Promise<object> {
    if (!source.api_key) throw new QueryError('Connection failed', 'An OpiCalc API key is required', {});
    const url = new URL(API_BASE + path);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    let response: Response;
    try {
      response = await fetch(url, {
        headers: { 'X-API-Key': source.api_key, 'User-Agent': 'OpiCalc-ToolJet/1.0.0' },
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new QueryError('Query could not be completed', 'Unable to reach OpiCalc', {});
    }
    if (!response.ok) {
      throw new QueryError('Query could not be completed', 'OpiCalc returned HTTP ' + response.status, {
        status: response.status,
      });
    }
    return (await response.json()) as object;
  }

  async run(source: SourceOptions, options: QueryOptions): Promise<QueryResult> {
    let data: object;
    switch (options.operation) {
      case 'search_drugs':
        data = await this.request(source, '/drugs/search', { q: options.query || '' });
        break;
      case 'get_drug':
        if (!options.slug || !/^[a-z0-9-]+$/i.test(options.slug)) {
          throw new QueryError('Invalid input', 'Enter a drug slug', {});
        }
        data = await this.request(source, '/drugs/' + encodeURIComponent(options.slug));
        break;
      case 'check_interaction':
        data = await this.request(source, '/drugs/interactions', {
          drug1: options.drug1 || '',
          drug2: options.drug2 || '',
        });
        break;
      case 'search_guidelines':
        data = await this.request(source, '/guidelines', { q: options.query || '' });
        break;
      case 'list_calculators':
        data = await this.request(source, '/calculators', {
          q: options.query || '',
          computable_only: 'true',
          limit: '20',
        });
        break;
      default:
        throw new QueryError('Query could not be completed', 'Unknown OpiCalc operation', {});
    }
    return { status: 'ok', data };
  }

  async testConnection(source: SourceOptions): Promise<ConnectionTestResult> {
    try {
      await this.request(source, '/usage');
      return { status: 'ok' };
    } catch {
      return { status: 'failed', message: 'Check your OpiCalc API key and network connection' };
    }
  }
}
