// Widget test gate: a PR that changes widget code must change a test, and a key it adds to a
// widget definition must be mentioned by a test it changes (or be excluded with a reason).
// Only the PR's diff is checked, so widgets with no tests today never fail on their own.
// CLI and CI usage: frontend/scripts/check-widget-tests.js.

const DEFINITIONS_ROOT = 'packages/widget-definitions/src/';
const DEFINITION_FILE = /^packages\/widget-definitions\/src\/widgets\/[^/]+\.[jt]s$/;
const WIDGETS_ROOT = 'frontend/src/AppBuilder/Widgets/';
const CODE_FILE = /\.[jt]sx?$/;
const SPEC_FILE = /\.(?:spec|test|cy)\.[jt]sx?$/;
const SURFACE_SECTIONS = ['others', 'validation', 'properties', 'events', 'styles', 'exposedVariables'];
const OVERRIDE_LABEL = 'no-tests-needed';

function isTestPath(filePath) {
  return (
    filePath.includes('/__tests__/') || SPEC_FILE.test(filePath) || filePath.startsWith('cypress-tests/cypress/e2e/')
  );
}

function isWidgetCodePath(filePath) {
  if (isTestPath(filePath) || !CODE_FILE.test(filePath)) return false;
  return filePath.startsWith(WIDGETS_ROOT) || filePath.startsWith(DEFINITIONS_ROOT);
}

// Definitions are plain object literals with two-space sections and four-space keys.
function surfaceKeys(source) {
  if (!source) return { componentType: null, keys: [] };
  const keys = [];
  for (const section of SURFACE_SECTIONS) {
    const body = source.match(new RegExp(`^  ${section}: \\{\\n([\\s\\S]*?)^  \\},?`, 'm'))?.[1];
    if (!body) continue;
    for (const match of body.matchAll(/^ {4}(?:['"]([^'"]+)['"]|([A-Za-z_$][\w$]*))\s*:/gm)) {
      keys.push(`${section}.${match[1] ?? match[2]}`);
    }
  }
  const actions = source.match(/^ {2}actions: \[([\s\S]*?)^ {2}\],?/m)?.[1] ?? '';
  for (const match of actions.matchAll(/^ {6}handle:\s*['"]([^'"]+)['"]/gm)) keys.push(`actions.${match[1]}`);
  const componentType = source.match(/^ {2}component:\s*['"]([^'"]+)['"]/m)?.[1] ?? null;
  return { componentType, keys };
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function checkWidgetTests({ changedFiles, readBase, readHead, exclusions = {}, allowNoTestChanges = false }) {
  const errors = [];
  const notes = [];

  for (const [widget, keys] of Object.entries(exclusions)) {
    for (const [key, reason] of Object.entries(keys)) {
      if (typeof reason !== 'string' || !reason.trim()) errors.push(`Exclusion ${widget} › ${key} needs a reason`);
    }
  }

  const present = changedFiles.filter(({ status }) => status !== 'removed');
  const changedTests = present.filter(({ path }) => isTestPath(path));
  const changedCode = present.filter(({ path }) => isWidgetCodePath(path));

  // Check 2 — widget code changed, no test changed.
  if (changedCode.length && !changedTests.length) {
    const files = changedCode.map(({ path }) => `  - ${path}`).join('\n');
    if (allowNoTestChanges) notes.push(`Widget code changed without a test change (\`${OVERRIDE_LABEL}\`):\n${files}`);
    else {
      errors.push(
        `Widget code changed but no test was added or changed:\n${files}\n` +
          `Add or update a Jest spec (__tests__/) or a Cypress spec (cypress-tests/cypress/e2e/). ` +
          `If no test is needed (refactor, copy, styling), add the \`${OVERRIDE_LABEL}\` label and say why in the PR description.`
      );
    }
  }

  // Check 1 — a key added to a widget definition needs a changed test that mentions it.
  const testSources = changedTests.map(({ path }) => readHead(path) ?? '');
  for (const { path } of present.filter(({ path }) => DEFINITION_FILE.test(path))) {
    const head = surfaceKeys(readHead(path));
    const baseKeys = new Set(surfaceKeys(readBase(path)).keys);
    const widget = head.componentType ?? path;
    const excluded = { ...exclusions['*'], ...exclusions[widget] };
    for (const key of head.keys) {
      if (baseKeys.has(key) || excluded[key]) continue;
      const name = new RegExp(`(?<![\\w$])${escapeRegExp(key.slice(key.indexOf('.') + 1))}(?![\\w$])`);
      if (testSources.some((source) => name.test(source))) continue;
      errors.push(
        `${widget}: new key ${key} (${path}) is not mentioned by any test this PR adds or changes. ` +
          `Test it, or add it to frontend/src/test/app-builder/widget-test-exclusions.json with a reason.`
      );
    }
  }

  return { errors, notes };
}

module.exports = { checkWidgetTests, isTestPath, isWidgetCodePath, surfaceKeys, OVERRIDE_LABEL };
