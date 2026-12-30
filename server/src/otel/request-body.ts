import { TOOLJET_EDITIONS } from '../modules/app/constants';
import { getTooljetEdition } from '../helpers/utils.helper';
import { ATTR } from './semconv';
import { isCredentialKey, sanitizeTraceObject } from './sanitize';

type RequestBodyMode = 'shape' | 'full' | 'off';
type FailedRequest = { originalUrl?: string; url?: string; headers?: Record<string, unknown>; body?: unknown };

const MAX_FIELDS = 50;
const MAX_DEPTH = 2;
const FIELD_NAME = /^[\w.-]{1,64}$/;
const MAX_FULL_LENGTH = 4096;
// Larger bodies cost too much to redact on the request path.
const MAX_FULL_CONTENT_LENGTH = 64 * 1024;

// Routes that exist to receive credentials, some under plain names like `value`. Never recorded in full.
const CREDENTIAL_ROUTES =
  /\/api\/(?:v\d+\/)?(?:authenticate|session|sso|oauth|mcp-oauth|otp|reset-password|forgot-password|password-expired-reset|onboarding|organization-users|users|profile|personal-access-tokens|login-configs|instance-settings|scim|ext|license|smtp|organization-constants|data-sources|data-queries|query-library|git-sync|app-git|custom-domains|ai\/(?:test-key|update-key))(?=[/?]|$)/i;

/** OTEL_REQUEST_BODY: what a failed request's span says about its body. Full is refused on Cloud: customers' data. */
export function requestBodyMode(): RequestBodyMode {
  const mode = process.env.OTEL_REQUEST_BODY?.trim().toLowerCase();
  if (mode === 'off') return 'off';
  return mode === 'full' && getTooljetEdition() !== TOOLJET_EDITIONS.Cloud ? 'full' : 'shape';
}

export function requestBodyAttributes(request: FailedRequest): Record<string, string> {
  const { body } = request;
  const mode = requestBodyMode();
  if (mode === 'off' || !body || typeof body !== 'object' || Object.keys(body).length === 0) return {};

  if (mode === 'full' && mayRecordInFull(request)) {
    const redacted = JSON.stringify(sanitizeTraceObject(body));
    return { [ATTR.REQUEST_BODY]: redacted.slice(0, MAX_FULL_LENGTH) };
  }
  return { [ATTR.REQUEST_BODY_SHAPE]: JSON.stringify(shapeOf(body)) };
}

function mayRecordInFull({ originalUrl, url, headers }: FailedRequest): boolean {
  // Content-Length of a compressed body says nothing about its real size.
  const isSmall = !headers?.['content-encoding'] && Number(headers?.['content-length']) <= MAX_FULL_CONTENT_LENGTH;
  return isSmall && !CREDENTIAL_ROUTES.test(originalUrl || url || '');
}

function shapeOf(body: object): unknown {
  let fieldsLeft = MAX_FIELDS;

  // A mislabelled body can parse into one field whose name is the whole body.
  let unnamed = 0;
  const label = (name: string) => (FIELD_NAME.test(name) ? name : `[field ${++unnamed}]`);

  const describe = (value: unknown, depth: number): unknown => {
    if (value === null) return 'null';
    if (typeof value === 'string') return `string(${value.length})`;
    if (Array.isArray(value)) return `array(${value.length})`;
    if (Buffer.isBuffer(value)) return `binary(${value.length})`;
    if (typeof value !== 'object') return typeof value;

    const names = Object.keys(value);
    if (depth === MAX_DEPTH) return `object(${names.length})`;

    const kept = names.slice(0, fieldsLeft);
    fieldsLeft -= kept.length;
    const shape = kept.map((name) => {
      const field = (value as Record<string, unknown>)[name];
      // No size for secrets: a password's length is a hint.
      return [label(name), isCredentialKey(name) ? typeof field : describe(field, depth + 1)];
    });
    if (kept.length < names.length) shape.push(['…', `${names.length - kept.length} more`]);
    return Object.fromEntries(shape);
  };

  return describe(body, 0);
}
