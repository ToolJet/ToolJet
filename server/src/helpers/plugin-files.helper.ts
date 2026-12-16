import { decode } from 'js-base64';

function parseJsonObject(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function isJsonObjectText(content: unknown): boolean {
  return typeof content === 'string' && parseJsonObject(content) !== null;
}

/**
 * Plugin manifest/operations files are stored base64-encoded in `files.data`.
 * Returns null when the stored bytes are not a JSON object, so one damaged
 * plugin cannot take down every endpoint that lists plugins or data sources.
 */
export function parseStoredPluginJsonFile(data: Buffer | Uint8Array | string): Record<string, unknown> | null {
  const raw = typeof data === 'string' ? data : Buffer.from(data).toString('utf8');
  try {
    return parseJsonObject(decode(raw));
  } catch {
    return null;
  }
}
