import { OrganizationConstantType } from '../constants';

export type ReferencePrefix = 'constants' | 'secrets';

/**
 * One workspace constant reference: `constants.NAME` or `secrets.NAME`, closed by `}}` with optional whitespace
 * between. Whitespace may also be a JSON escape (`\n`, `\t`, `\r`), because the scan reads stored JSON text. Anchored on the closing braces so it also finds a reference inside an expression or after other text.
 * The name is captured whole, so `API` never matches `API_URL` or `API.length`. The character before the prefix
 * must not continue an identifier or a property path (`myconstants.X`, `globals.constants.X`).
 *
 * Groups: 1 = the character before, 2 = prefix, 3 = name. Written for both Postgres ARE (`regexp_matches`) and
 * JavaScript, so the unit spec pins what the database runs. Bare reads (`constants.X` outside braces) and computed
 * access (`constants['X']`) are deliberately not matched.
 */
export const CONSTANT_REFERENCE_PATTERN =
  '(^|[^A-Za-z0-9_$.]|\\\\[nrt])(constants|secrets)\\.([A-Za-z0-9_]+)(\\s|\\\\[nrt])*\\}\\}';

// Server constants come from the environment, not the database, and are never scanned.
export function referencePrefix(type: OrganizationConstantType): ReferencePrefix | null {
  if (type === OrganizationConstantType.GLOBAL) return 'constants';
  if (type === OrganizationConstantType.SECRET) return 'secrets';
  return null;
}

export const typeOfPrefix = (prefix: string): OrganizationConstantType =>
  prefix === 'secrets' ? OrganizationConstantType.SECRET : OrganizationConstantType.GLOBAL;
