export type ObjectBodyEncoding = 'utf-8' | 'base64';

const TEXT_TYPES = new Set(['application/json', 'application/xml', 'application/javascript', 'application/x-yaml']);

/** Content types whose bytes are text. Parameters such as `; charset=utf-8` are ignored. */
export function isTextContentType(contentType: string | undefined): boolean {
  const type = (contentType ?? '').split(';')[0].trim().toLowerCase();
  return type.startsWith('text/') || TEXT_TYPES.has(type);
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
 * With no content type the bytes decide, so a text file uploaded without one still reads as text.
 */
export function encodeObjectBody(
  bytes: Buffer,
  contentType?: string
): { Body: string; BodyEncoding: ObjectBodyEncoding } {
  const isText = contentType ? isTextContentType(contentType) : isValidUtf8(bytes);
  return isText
    ? { Body: bytes.toString('utf-8'), BodyEncoding: 'utf-8' }
    : { Body: bytes.toString('base64'), BodyEncoding: 'base64' };
}
