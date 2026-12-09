import { createHash } from 'crypto';

/** The parts of a request a confirmation is bound to. */
export type BoundRequest = {
  method: string;
  url: string;
  workspaceId?: string;
  body?: unknown;
};

/** JSON with object keys sorted, so the same body always gives the same text. */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.keys(value as object)
      .sort()
      .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${stableStringify((value as Record<string, unknown>)[key])}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/**
 * One hash for the exact action: method, URL with its query, workspace and body. An approval works only for a request
 * with the same hash, so a script can't swap in a different action after the password was typed.
 *
 * A multipart upload's file isn't parsed yet when this runs, so only its other fields are bound.
 */
export function requestHash({ method, url, workspaceId, body }: BoundRequest): string {
  return sha256(stableStringify([method.toUpperCase(), url, workspaceId ?? null, body ?? null]));
}

const SECRET_KEY = /pass|secret|token|key|credential|cert|private|auth|session|cookie/i;
const MAX_DETAILS = 12;
const MAX_VALUE_LENGTH = 120;

export type ActionDetail = { name: string; value: string };

function shorten(text: string): string {
  return text.length > MAX_VALUE_LENGTH ? `${text.slice(0, MAX_VALUE_LENGTH - 1)}…` : text;
}

/**
 * The request's fields, for the confirm window to show what will change. Values whose names look secret are hidden.
 */
/** Nothing to show: no value, blank text, or an empty list or object. */
function isEmpty(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  return typeof value === 'object' && Object.keys(value).length === 0;
}

export function actionDetails(params: Record<string, unknown> | undefined, body: unknown): ActionDetail[] {
  const details: ActionDetail[] = [];
  const add = (name: string, value: unknown) => {
    if (details.length >= MAX_DETAILS || isEmpty(value)) return;
    if (SECRET_KEY.test(name)) return details.push({ name, value: '(hidden)' });
    const text = typeof value === 'string' ? value : stableStringify(value);
    details.push({ name, value: shorten(text) });
  };
  for (const [name, value] of Object.entries(params ?? {})) add(name, value);
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    for (const [name, value] of Object.entries(body as Record<string, unknown>)) add(name, value);
  } else if (body !== undefined && body !== null && body !== '') {
    add('body', body);
  }
  return details;
}
