// Widget test gate: a PR that changes a widget must change a test of that widget, and a key it
// adds to a widget definition must be mentioned by such a test (or be excluded with a reason).
// Only the PR's diff is checked, so widgets with no tests today never fail on their own.
// It checks that tests exist and name the key, not that they test the behavior.
// CLI and CI usage: frontend/scripts/check-widget-tests.js.

const DEFINITIONS_ROOT = 'packages/widget-definitions/src/';
const DEFINITION_FILE = /^packages\/widget-definitions\/src\/widgets\/([^/]+)\.[jt]s$/;
const WIDGETS_ROOT = 'frontend/src/AppBuilder/Widgets/';
const APP_BUILDER_TESTS = [
  'frontend/src/AppBuilder/',
  'frontend/src/test/app-builder/',
  'cypress-tests/cypress/e2e/happyPath/appbuilder/',
];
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

function isDefinitionPath(filePath) {
  return DEFINITION_FILE.test(filePath);
}

// config is a widget definition object as exported by packages/widget-definitions.
function surfaceKeys(config) {
  const keys = [];
  for (const section of SURFACE_SECTIONS) {
    for (const key of Object.keys(config?.[section] ?? {})) keys.push(`${section}.${key}`);
  }
  for (const action of Array.isArray(config?.actions) ? config.actions : []) {
    if (action?.handle) keys.push(`actions.${action.handle}`);
  }
  return keys;
}

function normalize(name) {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

// Widgets/ folders and files whose name is not the widget's definition file name or component.
// A spec in loadWidgetDefinitions.spec.js fails when a new one appears without an entry here.
const RUNTIME_WIDGET_ALIASES = {
  Date: ['DatePickerV2', 'DatetimePickerV2', 'DaterangePicker', 'TimePicker'],
  DraftEditor: ['RichTextEditor'],
  NewTable: ['Table'],
  PhoneCurrency: ['PhoneInput', 'CurrencyInput'],
  Rating: ['StarRating'],
  TabNavItem: ['Tabs'],
  Toggle: ['ToggleSwitch'],
  ToggleV2: ['ToggleSwitchV2'],
};

// The names a Widgets/ folder or file (or a folder or file in a test path) stands for.
function runtimeWidgetNames(entry) {
  return [entry, ...(RUNTIME_WIDGET_ALIASES[entry] ?? [])];
}

// The widget a code path belongs to, or null for code shared by every widget. Widget folders
// and files under Widgets/ are PascalCase; lowercase entries and BaseComponents are shared.
function widgetOf(filePath, loadDefinition) {
  const definition = filePath.match(DEFINITION_FILE);
  if (definition) {
    const configs = loadDefinition(filePath, 'head') ?? loadDefinition(filePath, 'base') ?? [];
    const components = configs.map(({ component }) => component);
    return { label: components[0] ?? definition[1], names: [...components, definition[1]] };
  }
  if (filePath.startsWith(WIDGETS_ROOT)) {
    const entry = filePath.slice(WIDGETS_ROOT.length).split('/')[0].split('.')[0];
    if (/^[A-Z]/.test(entry) && entry !== 'BaseComponents') return { label: entry, names: runtimeWidgetNames(entry) };
  }
  return null;
}

// An App Builder test belongs to a widget when a folder or file name in its path names it
// (Widgets/Tabs/__tests__/…, Rating/__tests__/StarRating.spec.jsx, components/button/….cy.js).
// Shared widget code accepts any App Builder test.
function testBelongsTo(testPath, widget) {
  if (!APP_BUILDER_TESTS.some((root) => testPath.startsWith(root))) return false;
  if (!widget) return true;
  const segments = new Set(
    testPath.split('/').flatMap((segment) => runtimeWidgetNames(segment.split('.')[0]).map(normalize))
  );
  return widget.names.some((name) => segments.has(normalize(name)));
}

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:\\])\/\/.*$/gm, '$1');
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function describeWidget(widget) {
  if (!widget) return null;
  const seen = new Set();
  return widget.names.filter((name) => !seen.has(normalize(name)) && seen.add(normalize(name))).join(' / ');
}

function checkWidgetTests({ changedFiles, loadDefinition, readTest, exclusions = {}, allowNoTestChanges = false }) {
  const errors = [];
  const notes = [];

  for (const [widget, keys] of Object.entries(exclusions)) {
    for (const [key, reason] of Object.entries(keys)) {
      if (typeof reason !== 'string' || !reason.trim()) errors.push(`Exclusion ${widget} › ${key} needs a reason`);
    }
  }

  const present = changedFiles.filter(({ status }) => status !== 'removed');
  const changedTests = present.filter(({ path }) => isTestPath(path)).map(({ path }) => path);
  const testsOf = (widget) => changedTests.filter((testPath) => testBelongsTo(testPath, widget));

  // Rule 1 — changed widget code needs a changed test of that widget.
  const groups = new Map();
  for (const { path } of present.filter(({ path }) => isWidgetCodePath(path))) {
    const widget = widgetOf(path, loadDefinition);
    const key = widget ? normalize(widget.label) : '';
    if (!groups.has(key)) groups.set(key, { widget, paths: [] });
    const group = groups.get(key);
    if (widget) group.widget.names = [...new Set([...group.widget.names, ...widget.names])];
    group.paths.push(path);
  }
  for (const { widget, paths } of groups.values()) {
    if (testsOf(widget).length) continue;
    const files = paths.map((path) => `  - ${path}`).join('\n');
    const names = describeWidget(widget);
    const what = widget ? `${widget.label} widget code` : 'Shared widget code';
    if (allowNoTestChanges) {
      notes.push(`${what} changed without a test change (\`${OVERRIDE_LABEL}\`):\n${files}`);
      continue;
    }
    errors.push(
      `${what} changed, but no ${widget ? `${widget.label} test` : 'App Builder test'} was added or changed:\n${files}\n` +
        (widget
          ? `Add or update a test whose path names ${names}: a Jest spec in its __tests__/ folder, or a Cypress spec under cypress-tests/cypress/e2e/happyPath/appbuilder/. `
          : `Add or update a test under frontend/src/AppBuilder/ or cypress-tests/cypress/e2e/happyPath/appbuilder/. `) +
        `If no test is needed (refactor, copy, styling), add the \`${OVERRIDE_LABEL}\` label and say why in the PR description.`
    );
  }

  // Rule 2 — a key added to a widget definition needs a changed test of that widget that mentions it.
  for (const { path } of present.filter(({ path }) => isDefinitionPath(path))) {
    const widget = widgetOf(path, loadDefinition);
    const sources = testsOf(widget).map((testPath) => stripComments(readTest(testPath) ?? ''));
    const baseConfigs = loadDefinition(path, 'base') ?? [];
    for (const config of loadDefinition(path, 'head') ?? []) {
      const baseKeys = new Set(surfaceKeys(baseConfigs.find(({ component }) => component === config.component)));
      const excluded = { ...exclusions['*'], ...exclusions[config.component] };
      for (const key of surfaceKeys(config)) {
        if (baseKeys.has(key) || excluded[key]) continue;
        const name = new RegExp(`(?<![\\w$])${escapeRegExp(key.slice(key.indexOf('.') + 1))}(?![\\w$])`);
        if (sources.some((source) => name.test(source))) continue;
        errors.push(
          `${config.component}: new key ${key} (${path}) is not mentioned by any ${config.component} test this PR adds or changes ` +
            `(a test whose path names ${describeWidget(widget)}; comments don't count). ` +
            `Test it, or add it to frontend/src/test/app-builder/widget-test-exclusions.json with a reason.`
        );
      }
    }
  }

  return { errors, notes };
}

module.exports = {
  checkWidgetTests,
  isDefinitionPath,
  isTestPath,
  isWidgetCodePath,
  normalizeWidgetName: normalize,
  runtimeWidgetNames,
  surfaceKeys,
  OVERRIDE_LABEL,
};
