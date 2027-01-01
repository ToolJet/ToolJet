/** @jest-environment node */
import { runRules } from '../runRules';
import type { FieldContext } from '../fieldContext';
import { readVariableWrites } from '../variableWrites';

const components: Record<string, string> = { button1: 'button-id', map1: 'map-id', app: 'app-id' };

const field: FieldContext = {
  mode: 'binding',
  lang: 'javascript',
  moduleId: 'canvas',
  rootKind: 'binding',
  roots: new Set(['components', 'queries', 'variables', 'page', 'globals', 'constants']),
  surface: 'property_field',
  rowNames: [],
  values: {},
  componentNames: () => ['button1', 'map1', 'app'],
  componentIdByName: (name) => components[name],
  pageOfComponent: () => null,
  queryNames: () => ['orders'],
  queryIdByName: (name) => (name === 'orders' ? 'query-id' : undefined),
  isKnownId: () => false,
  warningState: () => ({
    queries: { orders: { customKey: null } },
    globals: { currentUser: {} },
    page: { handle: 'home', variables: {} },
    constants: { API_URL: 'example' },
  }),
  componentWarningInfo: (id) => {
    if (id === 'map-id') return { kind: 'Map', exposed: [], actions: {}, properties: [], runtime: {} };
    if (id === 'app-id') return { kind: 'LibraryComponent', exposed: [], actions: {}, properties: [], runtime: {} };
    return {
      kind: 'Button',
      exposed: ['buttonText'],
      actions: {
        setText: {
          name: 'setText',
          says: 'Set text',
          args: [{ name: 'text', type: 'string', optional: false }],
          deprecated: false,
        },
      },
      properties: ['text'],
      runtime: { fromRuntime: undefined },
    };
  },
};

// Break this catches: warning keys ignore the definition, the runtime or the late-keys list.
test('checks declared and runtime keys, with diagnostics limited to the wrong segment', () => {
  const text = '{{ components.button1.text + queries.orders.dta + constants.API_URLL }}';
  expect(runRules(text, field)).toMatchObject([
    {
      ruleId: 'unknown-property',
      level: 'warning',
      from: text.indexOf('.text') + 1,
      help: 'text is a setting. The value you can read is buttonText.',
      fix: { insert: 'buttonText' },
    },
    { ruleId: 'unknown-key', level: 'warning', fix: { insert: 'data' } },
    { ruleId: 'unknown-key', level: 'warning', fix: { insert: 'API_URL' } },
  ]);
  expect(
    runRules(
      '{{ components.map1.bounds + components.app.dynamic + components.button1.fromRuntime + queries.orders.customKey }}',
      field
    )
  ).toEqual([]);
});

// Break this catches: the editor checks dynamic arguments or misses a known component action with bad literals.
test('checks only known typed arguments and skips count with spreads', () => {
  expect(runRules('{{ components.button1.setText(123, other) }}', field)).toMatchObject([
    { ruleId: 'argument-count', help: 'This passes 2.' },
    { ruleId: 'argument-type', help: 'This passes a number.' },
  ]);
  expect(runRules('{{ components.button1.setText(...args) + components.button1.setText(value) }}', field)).toEqual([]);
  expect(runRules('{{ components.button1.setTxt() }}', field)).toMatchObject([
    { ruleId: 'unknown-property', message: 'button1 has no action setTxt', fix: { insert: 'setText' } },
  ]);
});

// Break this catches: the second wave is enabled before rollout or warns when a variable setter uses a dynamic key.
test('gates second-wave warnings and suppresses variable warnings for computed setters', () => {
  const text = '{{ variables.missing + page.variables.search + queries.orders.run() }}';
  const variableWrites = () => ({
    variables: new Set(['present']),
    pageVariables: new Set(['search']),
    computed: false,
  });
  expect(runRules(text, { ...field, variableWrites })).toEqual([]);
  expect(runRules(text, { ...field, variableWrites, secondWaveWarnings: true })).toMatchObject([
    { ruleId: 'variable-never-set', path: 'variables.missing' },
    { ruleId: 'action-in-binding', path: 'queries.orders.run' },
  ]);
  expect(
    runRules(text, {
      ...field,
      variableWrites: () => ({ ...variableWrites(), computed: true }),
      secondWaveWarnings: true,
    })
  ).toMatchObject([{ ruleId: 'action-in-binding' }]);
});

// Break this catches: reads or unset actions count as writers, or dynamic setters are missed.
test('indexes query and event setters without treating a dynamic read as a dynamic write', () => {
  const queries = [
    {
      kind: 'runjs',
      options: { code: "actions.getVariable(input); actions.unSetVariable('old'); actions.setVariable('search', '');" },
    },
    {
      kind: 'restapi',
      options: { enableTransformation: true, transformation: "actions.setPageVariable('region', '');" },
    },
  ];
  const events = [{ event: { actionId: 'set-page-variable', key: 'selection' } }];
  const writes = readVariableWrites(queries, events);
  expect([...writes.variables]).toEqual(['search']);
  expect([...writes.pageVariables]).toEqual(['region', 'selection']);
  expect(writes.computed).toEqual(false);
  expect(
    readVariableWrites([...queries, { kind: 'runjs', options: { code: 'actions.setVariable(input, true);' } }], events)
      .computed
  ).toEqual(true);
  expect(
    readVariableWrites(queries, [{ event: { actionId: 'set-page-variable', key: '{{input.key}}' } }]).computed
  ).toEqual(true);
});

// Break this catches: supported late query metadata or the optional callback argument gets flagged.
test('accepts query response keys before the first run and the optional RunJS callback object', () => {
  expect(
    runRules('{{ queries.orders.request + queries.orders.response + queries.orders.responseHeaders }}', field)
  ).toEqual([]);
  const code = { ...field, mode: 'code' as const, roots: new Set([...field.roots, 'actions']) };
  expect(runRules("queries.orders.run({}, {}); actions.runQuery('orders', {}, 'canvas', {});", code)).toEqual([]);
});

// Break this catches: a dynamic element hides the known type of an inline object or list.
test('recognizes inline object and list argument types without inspecting their runtime values', () => {
  const text = '{{ components.button1.setText({ current: selected }) + components.button1.setText([selected]) }}';
  expect(runRules(text, field)).toMatchObject([
    { ruleId: 'argument-type', help: 'This passes an object.' },
    { ruleId: 'argument-type', help: 'This passes a list.' },
  ]);
});
