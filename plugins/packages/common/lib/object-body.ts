export type ObjectBodyEncoding = 'utf-8' | 'base64';

/** Binary objects larger than this are not read through a query; use a signed URL instead. */
export const MAX_BINARY_OBJECT_BYTES = 25 * 1024 * 1024;

const TEXT_TYPES = new Set([
  'application/json',
  'application/xml',
  'application/javascript',
  'application/x-yaml',
  'application/yaml',
  'application/x-ndjson',
  'application/sql',
]);

const GENERIC_BINARY_TYPES = new Set(['application/octet-stream', 'binary/octet-stream']);

const mediaType = (contentType: string | undefined): string => (contentType ?? '').split(';')[0].trim().toLowerCase();

/** Content types whose bytes are text. Parameters such as `; charset=utf-8` are ignored. */
export function isTextContentType(contentType: string | undefined): boolean {
  const type = mediaType(contentType);
  return type.startsWith('text/') || TEXT_TYPES.has(type) || type.endsWith('+json') || type.endsWith('+xml');
}

/**
 * True when the declared type says binary. A missing or generic octet-stream type is not binary here:
 * its bytes decide, so the size of a text file stored that way says nothing yet.
 */
export function isDeclaredBinary(contentType: string | undefined): boolean {
  const type = mediaType(contentType);
  return !!type && !GENERIC_BINARY_TYPES.has(type) && !isTextContentType(type);
}

const isValidUtf8 = (bytes: Buffer): boolean => {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
};

/**
 * An object's body as a string that survives JSON: text as UTF-8, anything else as base64.
 * With no content type, or a generic octet-stream one, the bytes decide, so a text file uploaded
 * without a specific type still reads as text.
 */
export function encodeObjectBody(
  bytes: Buffer,
  contentType?: string
): { Body: string; BodyEncoding: ObjectBodyEncoding } {
  const type = mediaType(contentType);
  const isText = !type || GENERIC_BINARY_TYPES.has(type) ? isValidUtf8(bytes) : isTextContentType(type);
  return isText
    ? { Body: bytes.toString('utf-8'), BodyEncoding: 'utf-8' }
    : { Body: bytes.toString('base64'), BodyEncoding: 'base64' };
}
