import { getDependencySections } from '@/AppBuilder/_utils/entityUsage';

// Loaded with the results panel. The dependency viewer omits definitions without any edges.
// Limit the review to the current Visual Builder page and keep only display names in the UI.
export function usageFindings(state, recording) {
  if (recording.isCodeMode || !state?.dependencyGraph?.modules?.canvas?.graph) return [];
  const queries = state.dataQuery?.queries?.modules?.canvas ?? [];
  const definitions = state.getVariableDefinitions?.('canvas') ?? [];
  if (!queries.length && !definitions.length) return [];

  const connected = getDependencySections(state, 'canvas');
  const usedQueries = new Set(connected.queries.map((query) => query.id));
  const usedVariables = new Set();
  for (const scope of ['app', 'page']) {
    for (const variable of connected.variables[scope]) usedVariables.add(`${scope}:${variable.name}`);
  }
  for (const row of recording.rows) {
    if (row.moduleId && row.moduleId !== 'canvas') continue;
    if (row.kind === 'query' || row.kind === 'js') usedQueries.add(row.entityId);
    if (row.actionId === 'set-custom-variable') usedVariables.add(`app:${row.detail}`);
    if (row.actionId === 'set-page-variable') usedVariables.add(`page:${row.detail}`);
  }

  const findings = [];
  function suggest(id, singular, plural, names) {
    if (!names.length) return;
    findings.push({
      id,
      title: `${names.length} potentially unused ${names.length === 1 ? singular : plural}`,
      evidence: 'No references found in the current page’s dependencies.',
      names: names.sort(),
      next: 'Check other pages and dynamic references before removing anything.',
    });
  }
  suggest(
    'unused-queries',
    'query',
    'queries',
    queries
      .filter(
        ({ id, name, options }) =>
          id && name && !usedQueries.has(id) && !options?.runOnDependencyChange && !options?.run_on_dependency_change
      )
      .map(({ name }) => name)
  );
  suggest(
    'unused-variables',
    'variable',
    'variables',
    definitions
      .filter(({ name, scope }) => !usedVariables.has(`${scope}:${name}`))
      .map(({ name, scope }) => `${scope === 'page' ? 'Page' : 'App'} · ${name}`)
  );
  return findings;
}
