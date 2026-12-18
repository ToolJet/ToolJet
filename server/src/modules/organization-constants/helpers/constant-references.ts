import { OrganizationConstantType } from '../constants';

export type ReferencePrefix = 'constants' | 'secrets';

/**
 * A `{{ ... }}` block, lazily to the first `}}` as the runtime does. Group 1 = the expression between the braces.
 * `[\\s\\S]` rather than `.` so a block with a raw newline still matches in JavaScript.
 */
export const CONSTANT_BLOCK_PATTERN = '\\{\\{([\\s\\S]*?)\\}\\}';

/**
 * One workspace constant reference inside a block's expression: `constants.NAME` or `secrets.NAME`, anywhere in the
 * expression, with optional whitespace around the dot and optional chaining (`constants . NAME`, `constants?.NAME`) (`constants.A + '/v1'`, `constants.A + constants.B`, `secrets.KEY.trim()`). Names are identifiers
 * (`[A-Za-z0-9_]`, as create enforces), so nothing needs escaping.
 * The name is captured whole and must end at a character that cannot continue an identifier (`[A-Za-z0-9_$]`) or at
 * the end of the expression, so `API` never matches `API_URL` or `API2` but does match `API.length` and `API + 'x'`.
 * The end is a lookahead, so it does not eat the character the next reference may need before it. The character
 * before the prefix must not continue an identifier or a property path (`myconstants.X`, `globals.constants.X`);
 * it may be a JSON whitespace escape (`\n`, `\t`, `\r`), because the scan reads stored JSON text.
 *
 * Groups: 1 = the character before, 2 = prefix, 3 = name. Run on each block's expression (group 1 of
 * CONSTANT_BLOCK_PATTERN), so text outside `{{ }}` is never matched. Both patterns are written for Postgres ARE
 * (`regexp_matches`) and JavaScript, so the unit spec pins what the database runs. Accepted false negatives: bare
 * reads outside a block and computed access (`constants['X']`).
 */
export const CONSTANT_REFERENCE_PATTERN =
  '(^|[^A-Za-z0-9_$.]|\\\\[nrt])(constants|secrets)(?:\\s|\\\\[nrt])*\\??\\.(?:\\s|\\\\[nrt])*([A-Za-z0-9_]+)(?=$|[^A-Za-z0-9_$])';

/**
 * The key the backend resolver reads: a block that is exactly `{{constants.<key>}}` (nothing between the braces and the
 * prefix), the key being everything up to `}}`. A rename may leave a name outside the identifier set (`API-HOST`) that
 * only this resolver can read, so the scan runs this pattern on each block's expression as well as
 * CONSTANT_REFERENCE_PATTERN. Same groups: 1 = empty, 2 = prefix, 3 = name. `[^\n]` because the resolver's `.` stops
 * at a newline while a Postgres `.` does not.
 */
export const CONSTANT_STORED_NAME_PATTERN = '(^)(constants|secrets)\\.([^\\n]+)$';

// Server constants come from the environment, not the database, and are never scanned.
export function referencePrefix(type: OrganizationConstantType): ReferencePrefix | null {
  if (type === OrganizationConstantType.GLOBAL) return 'constants';
  if (type === OrganizationConstantType.SECRET) return 'secrets';
  return null;
}

export const typeOfPrefix = (prefix: string): OrganizationConstantType =>
  prefix === 'secrets' ? OrganizationConstantType.SECRET : OrganizationConstantType.GLOBAL;
