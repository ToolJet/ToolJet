// The tables a promote was blocked on because the target environment does not have them yet, or null.
export const missingTablesFrom = (error) => {
  const raw = error?.error || error?.message;
  if (raw && typeof raw === 'object' && raw.code === 'TABLES_NOT_IN_TARGET_ENVIRONMENT' && Array.isArray(raw.tables)) {
    return raw.tables.filter((table) => table?.id);
  }
  return null;
};

// Why the dialog lists these tables. A table the app doesn't query (`needed_by_app: false`) is listed only because
// a table the app does query references it.
export const missingTablesHelp = (tables) => {
  const parents = tables.filter((table) => table.needed_by_app === false);
  if (!parents.length) return 'The app reads them there.';
  const names = parents.map((table) => table.name).join(', ');
  const needed = `${names} ${parents.length === 1 ? 'is' : 'are'} needed by other tables.`;
  return parents.length === tables.length ? needed : `The app reads the rest there; ${needed}`;
};

// The groups of tables (by name) that reference each other, directly or through others. None of a group can be
// promoted before the rest, so promoting them one by one can only fail.
export const tableCycles = (tables) => {
  const cycles = new Map();
  for (const table of tables) {
    if (!table.cycle_with?.length) continue;
    const ids = new Set([table.id, ...table.cycle_with]);
    cycles.set(
      [...ids].sort().join(),
      tables.filter((listed) => ids.has(listed.id)).map((listed) => listed.name)
    );
  }
  return [...cycles.values()];
};

// "a", "a and b", "a, b and c".
export const formatList = (names) =>
  names.length < 2 ? names.join() : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

// Promotes each table's structure (no rows) one environment up from the source, in order. Resolves with the name of
// the first table that failed and its error, or null when all went through.
export const promoteTablesOneUp = async (promoteTable, organizationId, tables, sourceEnvironmentId) => {
  for (const table of tables) {
    const result = await promoteTable(organizationId, table.id, sourceEnvironmentId).catch((error) => ({ error }));
    if (result?.error) {
      const reason = result.error?.message || result.error?.error || 'it could not be promoted';
      return { name: table.name, reason: typeof reason === 'string' ? reason : 'it could not be promoted' };
    }
  }
  return null;
};

// Promotes what the app takes along, one environment up from the source: each module (its tables first, then the
// module itself), then the app's own tables. A table a module and the app both read is promoted once. Resolves with
// the name of the first thing that failed and why, or null when all went through.
export const promoteWithAppOneUp = async (
  { promoteTable, promoteVersion },
  organizationId,
  plan,
  sourceEnvironmentId
) => {
  const promoted = new Set();
  const promoteTablesOnce = (tables) =>
    promoteTablesOneUp(
      async (org, id, source) => {
        if (promoted.has(id)) return {};
        const result = await promoteTable(org, id, source);
        promoted.add(id);
        return result;
      },
      organizationId,
      tables,
      sourceEnvironmentId
    );

  for (const module of plan.modules) {
    const failedTable = await promoteTablesOnce(module.tables);
    if (failedTable) return failedTable;
    const result = await promoteVersion(module.id, module.version_id, sourceEnvironmentId).catch((error) => ({
      error,
    }));
    if (result?.error) {
      return { name: module.name, reason: promoteErrorMessage(result.error, 'it could not be promoted').message };
    }
  }
  return promoteTablesOnce(plan.tables);
};

// The promote error's text and details, from either shape the API gives: a string, or { error, details }.
export const promoteErrorMessage = (error, fallback) => {
  const raw = error?.error || error?.message;
  const message = typeof raw === 'object' ? raw?.error || fallback : raw || fallback;
  const details = typeof raw === 'object' ? raw?.details : message;
  return { message, details: details || message };
};
