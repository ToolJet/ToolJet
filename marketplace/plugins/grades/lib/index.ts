import { QueryError, QueryResult, QueryService, ConnectionTestResult } from '@tooljet-marketplace/common';
import got, { Method } from 'got';
import { SourceOptions, QueryOptions, GradesResponse } from './types';

const BASE_URL = 'https://app.grades.com/api/v1';
const USER_AGENT = 'tooljet-marketplace-grades/1.0.0';
const TIMEOUT_MS = 60000;
const KEY_HELP = 'Add a valid Grades.com API key. Create one at https://my.grades.com/connect.';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

type Row = Record<string, unknown>;
type SearchParams = Record<string, string | number>;

function text(value: unknown): string {
  return value === undefined || value === null ? '' : String(value).trim();
}

function fail(description: string): never {
  throw new QueryError('Query could not be completed', description, {});
}

function uuidParam(value: unknown, label: string): string {
  const id = text(value).toLowerCase();
  if (!UUID_PATTERN.test(id)) {
    fail(`${label} must be an ID such as 4b2551e3-0000-4000-8000-000000000000.`);
  }
  return id;
}

function dateParam(value: unknown, label: string): string | undefined {
  const day = text(value);
  if (!day) return undefined;
  const parsed = new Date(`${day}T00:00:00Z`);
  if (!DATE_PATTERN.test(day) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== day) {
    fail(`${label} must be a date such as 2026-12-01.`);
  }
  return day;
}

function intParam(value: unknown, label: string, low: number, high: number): number | undefined {
  const raw = text(value);
  if (!raw) return undefined;
  const number = Number(raw);
  if (!Number.isInteger(number) || number < low || number > high) {
    fail(`${label} must be a whole number from ${low} to ${high}.`);
  }
  return number;
}

function asRows(value: unknown): Row[] {
  return Array.isArray(value) ? (value.filter((row) => row && typeof row === 'object') as Row[]) : [];
}

function asObject(value: unknown): Row {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {};
}

export default class Grades implements QueryService {
  async run(sourceOptions: SourceOptions, queryOptions: QueryOptions, _dataSourceId?: string): Promise<QueryResult> {
    switch (queryOptions.operation) {
      case 'list_businesses':
        return { status: 'ok', data: await this.listBusinesses(sourceOptions) };
      case 'search_reviews':
        return { status: 'ok', data: await this.searchReviews(sourceOptions, queryOptions) };
      case 'review_summary':
        return { status: 'ok', data: await this.reviewSummary(sourceOptions, queryOptions) };
      case 'draft_reply':
        return { status: 'ok', data: await this.draftReply(sourceOptions, queryOptions) };
      case 'send_review_request':
        return { status: 'ok', data: await this.sendReviewRequest(sourceOptions, queryOptions) };
      default:
        throw new QueryError('Query could not be completed', `Unknown operation ${queryOptions.operation}`, {});
    }
  }

  async testConnection(sourceOptions: SourceOptions): Promise<ConnectionTestResult> {
    try {
      await this.call(sourceOptions, 'GET', '/companies');
    } catch (error) {
      const description = error instanceof QueryError ? error.description : String(error);
      return { status: 'failed', message: description };
    }
    return { status: 'ok' };
  }

  private async call(
    sourceOptions: SourceOptions,
    method: Method,
    path: string,
    searchParams?: SearchParams,
    body?: Row
  ): Promise<GradesResponse> {
    const key = text(sourceOptions?.api_key);
    if (!key || /[^\x21-\x7e]/.test(key)) {
      fail(KEY_HELP);
    }

    let response;
    try {
      response = await got(`${BASE_URL}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${key}`,
          Accept: 'application/json',
          'User-Agent': USER_AGENT,
        },
        searchParams,
        json: body,
        responseType: 'text',
        throwHttpErrors: false,
        followRedirect: false,
        retry: 0,
        timeout: TIMEOUT_MS,
      });
    } catch (error) {
      const code = (error as { code?: string })?.code;
      fail(
        code === 'ETIMEDOUT'
          ? 'Grades.com took too long to answer. Please try again.'
          : 'Could not reach Grades.com. Please try again.'
      );
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(response.body);
    } catch {
      parsed = undefined;
    }
    const result = asObject(parsed) as GradesResponse;
    const status = response.statusCode;
    if (status >= 200 && status < 300) {
      if (!parsed || typeof parsed !== 'object') {
        fail('Grades.com sent an answer this data source could not read. Please try again.');
      }
      return result;
    }

    let detail = text(result.detail || result.title).slice(0, 500);
    if (status === 401) {
      detail = detail || KEY_HELP;
    }
    if (status === 429) {
      detail = detail || 'Too many requests.';
      const wait = text(response.headers['retry-after']);
      if (/^\d+$/.test(wait)) detail += ` Try again in ${wait} seconds.`;
    }
    throw new QueryError(
      'Query could not be completed',
      `${detail || 'The request did not work.'} (Grades.com, error ${status})`,
      {
        status,
      }
    );
  }

  private async listBusinesses(sourceOptions: SourceOptions): Promise<object> {
    const result = await this.call(sourceOptions, 'GET', '/companies');
    const businesses = asRows(result.data).map((row) => ({
      id: row.uuid,
      name: row.name,
      location: row.location_nickname,
      city: asObject(row.address).city,
      website: row.website,
    }));
    return { businesses, count: businesses.length };
  }

  private async searchReviews(sourceOptions: SourceOptions, options: QueryOptions): Promise<object> {
    const company = uuidParam(options.company, 'Business ID');
    const params: SearchParams = {};
    const query = text(options.query).slice(0, 100);
    if (query) params.s = query;
    const minRating = intParam(options.min_rating, 'Lowest rating', 1, 5);
    if (minRating !== undefined) params.min_rating = minRating;
    const maxRating = intParam(options.max_rating, 'Highest rating', 1, 5);
    if (maxRating !== undefined) params.max_rating = maxRating;
    const from = dateParam(options.published_from, 'Published from');
    if (from) params.published_from = from;
    const to = dateParam(options.published_to, 'Published to');
    if (to) params.published_to = to;
    params.limit = intParam(options.limit, 'Limit', 1, 100) ?? 25;
    const cursor = text(options.cursor);
    if (cursor) params.cursor = cursor;
    if (options.needs_reply === 'needs_reply') params.needs_reply = 'true';

    const result = await this.call(sourceOptions, 'GET', `/companies/${company}/reviews`, params);
    const reviews = asRows(result.data).map((row) => ({
      id: row.uuid,
      site: row.source_name,
      rating: row.rating,
      recommendation: row.recommendation,
      author: row.author,
      text: row.text,
      // Why a text is missing, when the review site does not allow showing it here.
      note: row.text_notice,
      published_at: row.published_at,
      url: row.external_url,
      reply: row.response_text,
      needs_reply: row.needs_reply,
    }));
    const nextCursor = text(asObject(result.meta).next_cursor);
    return { reviews, count: reviews.length, next_cursor: nextCursor };
  }

  private async reviewSummary(sourceOptions: SourceOptions, options: QueryOptions): Promise<object> {
    const company = uuidParam(options.company, 'Business ID');
    const from = dateParam(options.from, 'From');
    const to = dateParam(options.to, 'To');
    if (!from || !to) fail('Enter the first and the last day, such as 2026-12-01.');
    if (from > to) fail('The first day must be before the last day.');
    const result = await this.call(sourceOptions, 'GET', `/companies/${company}/stats/period`, { from, to });
    return asObject(result.data);
  }

  private async draftReply(sourceOptions: SourceOptions, options: QueryOptions): Promise<object> {
    const company = uuidParam(options.company, 'Business ID');
    const review = uuidParam(options.review, 'Review ID');
    const instructions = text(options.instructions);
    if (instructions.length > 1000) fail('Instructions can have at most 1,000 characters.');
    // Draft only: this endpoint saves and posts nothing.
    const result = await this.call(
      sourceOptions,
      'POST',
      `/companies/${company}/reviews/${review}/reply-draft`,
      undefined,
      instructions ? { instructions } : {}
    );
    const data = asObject(result.data);
    if (!text(data.draft)) fail('The draft is not ready yet. Please try again in a minute.');
    return {
      draft: data.draft,
      needs_review: Boolean(data.needs_review),
      remaining_this_month: data.remaining_this_month,
    };
  }

  private async sendReviewRequest(sourceOptions: SourceOptions, options: QueryOptions): Promise<object> {
    const company = uuidParam(options.company, 'Business ID');
    const email = text(options.email);
    if (email.split('@').length !== 2 || /\s/.test(email) || email.length > 254) {
      fail("Enter the customer's email address.");
    }
    const contact: Row = { email };
    const name = text(options.name);
    if (name) contact.name = name.slice(0, 255);
    // Email only: a text message needs the customer's recorded consent, which this data source cannot check.
    const body: Row = { contact, channels: ['email'] };
    const ref = text(options.external_ref);
    if (ref.length > 100) fail('Reference can have at most 100 characters.');
    if (ref) body.external_ref = ref;
    const delay = intParam(options.delay_minutes, 'Wait (minutes)', 0, 43200);
    if (delay) body.delay_minutes = delay;

    const result = await this.call(sourceOptions, 'POST', `/companies/${company}/review-requests`, undefined, body);
    const data = asObject(result.data);
    return {
      request_id: data.id,
      status: data.status,
      existing: Boolean(asObject(result.meta).existing),
      note: data.held_message,
    };
  }
}
