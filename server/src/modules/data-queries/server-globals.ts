// `globals.server` in any spelling: globals?.server, globals['server'], with spaces or line breaks.
const SERVER_GLOBAL = /\bglobals[\s?.()[\]"'`]*server\b/;
// The form resolveConstants reads.
const SERVER_USER_TEMPLATE = /(\{\{globals\.server\.currentUser.*?\}\})/;

export const isServerGlobal = (template: string): boolean => SERVER_GLOBAL.test(template);

// The text cut at each {{globals.server.currentUser.*}}: the templates are at the odd positions.
export const splitServerUserTemplates = (text: string): string[] => text.split(SERVER_USER_TEMPLATE);

// A value of 4 characters or more as each database's escaping writes it, so it can be scrubbed from a
// response that repeats the SQL. Shorter values are not scrubbed: they would match unrelated text.
export function withEscapedForms(value: string): string[] {
  if (value.length < 4 || !/['\\]/.test(value)) return [];
  const backslashes = value.replace(/\\/g, '\\\\');
  return [value.replace(/'/g, "''"), backslashes.replace(/'/g, "''"), backslashes.replace(/'/g, "\\'")];
}
