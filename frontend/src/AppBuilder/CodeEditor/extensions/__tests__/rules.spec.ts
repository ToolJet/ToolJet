/** @jest-environment node */
import { runRules } from '../runRules';
import { closestName, PHASE_1_RULES } from '../rules';
import { type FieldContext } from '../fieldContext';

const field: FieldContext = {
  mode: 'binding',
  lang: 'javascript',
  moduleId: 'canvas',
  rootKind: 'binding',
  roots: new Set([
    'components',
    'queries',
    'variables',
    'page',
    'globals',
    'constants',
    'listItem',
    'cardData',
    'rowData',
    'cellValue',
    'parameters',
    'input',
    '_',
    'moment',
  ]),
  surface: 'property_field',
  rowNames: [],
  values: {},
  componentNames: () => ['button1', 'button2', 'text2'],
  componentIdByName: (name) => (['button1', 'button2', 'text2'].includes(name) ? name : undefined),
  pageOfComponent: (name) => (name === 'modal1' ? 'Page 2' : null),
  queryNames: () => ['getOrders'],
  queryIdByName: (name) => (name === 'getOrders' ? 'query' : undefined),
  isKnownId: () => false,
};
const check = (text: string, context: FieldContext = field) => runRules(text, context, PHASE_1_RULES);

test('suggests only a unique name within the edit distance', () => {
  expect(closestName('buton1', ['button1', 'button2'])).toBe('button1');
  expect(closestName('Button1', ['button1'])).toBe('button1');
  expect(closestName('btn1', ['btn2', 'btn3'])).toBeNull();
  expect(closestName('xyz', ['button1'])).toBeNull();
});

test('reports just the invalid segment among multiple bindings', () => {
  const text = 'Hi {{components.buton1?.value}} and {{queries.getOrders.data}}';
  expect(check(text)).toEqual([
    {
      ruleId: 'unknown-component',
      path: 'components.buton1',
      level: 'error',
      from: text.indexOf('buton1'),
      to: text.indexOf('buton1') + 6,
      message: 'No component is named buton1',
      help: 'Did you mean button1?',
      fix: { label: 'Change to button1', insert: 'button1' },
    },
  ]);
  expect(check('{{ components.zzz }}')[0]).not.toHaveProperty('fix');
  expect(check('{{queries.getOrdrs.data}}')[0]).toMatchObject({
    ruleId: 'unknown-query',
    message: 'No query is named getOrdrs',
  });
  expect(check('{{compnents.button1}}')[0]).toMatchObject({
    ruleId: 'misspelled-namespace',
    message: "compnents isn't something you can read",
  });
});

test('distinguishes deleted IDs and components on a different page', () => {
  const id = '3f2a9c1e-0000-4000-8000-000000000000';
  for (const [namespace, entity] of [
    ['components', 'component'],
    ['queries', 'query'],
  ]) {
    const text = '{{' + namespace + '?.' + id + '.value}}';
    expect(check(text)).toMatchObject([
      {
        ruleId: 'deleted-reference',
        message: 'This points to a ' + entity + ' that was deleted',
        from: text.indexOf(id),
        to: text.indexOf(id) + id.length,
      },
    ]);
  }
  expect(check('{{components.modal1.x}}')).toMatchObject([
    { ruleId: 'component-on-other-page', message: 'modal1 is on the Page 2 page' },
  ]);
  expect(check('{{components.modal1.x}}', { ...field, rootKind: 'queryField', surface: 'query_field' })).toEqual([]);
});

test('checks syntax inside JavaScript and skips SQL syntax and valid special roots', () => {
  expect(check('{{ a + }}')).toMatchObject([{ ruleId: 'syntax', message: "This code isn't finished" }]);
  expect(check('a +')).toEqual([]);
  expect(check('{{ a + }}', { ...field, lang: 'sql' })).toEqual([]);
  expect(
    check(
      '{{Math.PI + listItem.x + cardData.x + rowData.x + cellValue + parameters.x + input.x + components.text2.text + globals.server.x}}'
    )
  ).toEqual([]);
  expect(check('{{components[name].x}}')).toEqual([]);
});

test('isolates rules and orders Errors before Warnings', () => {
  const warning = { ruleId: 'warning', level: 'warning' as const, from: 1, to: 2, message: 'warning', path: '' };
  const error = { ...warning, ruleId: 'error', level: 'error' as const, from: 10, to: 11 };
  expect(
    runRules('', field, [
      {
        id: 'throw',
        level: 'error',
        check: () => {
          throw new Error('broken rule');
        },
      },
      { id: 'warning', level: 'warning', check: () => [warning] },
      { id: 'error', level: 'error', check: () => [error] },
    ])
  ).toEqual([error, warning]);
});

test('checks only verified literal choice sets and literal query names in code', () => {
  const code = { ...field, mode: 'code' as const };
  expect(check("actions.showAlert('sucess', 'hi')", code)).toMatchObject([
    {
      ruleId: 'invalid-argument-choice',
      message: "sucess isn't one of the choices",
      help: 'Use success, error, info or warning.',
      fix: { insert: 'success' },
    },
  ]);
  expect(check("actions.generateFile('a', 'docx', data)", code)[0]).not.toHaveProperty('fix');
  expect(check("actions.toggleAppMode('blue')", code)).toMatchObject([{ ruleId: 'invalid-argument-choice' }]);
  expect(check("actions.showAlert(type, 'hi')", code)).toEqual([]);
  expect(check("actions.runQuery('getOrdrs')", code)).toMatchObject([
    { ruleId: 'unknown-query', fix: { insert: 'getOrders' } },
  ]);
  expect(check('actions.resetQuery(name)', code)).toEqual([]);
  expect(check("actions.toggleAppMode('')", code)).toEqual([]);
  expect(check("actions.generateFile(...fileArgs, 'data')", code)).toEqual([]);
});

test('reports app state read from a library query once, and nothing the library scope allows', () => {
  const library: FieldContext = {
    ...field,
    rootKind: 'libraryQuery',
    surface: 'query_field',
    roots: new Set(['constants', 'globals', 'input', 'parameters', 'secrets', 'moment', '_']),
  };
  const text = '{{components.buton1.value}} {{constants.API_URL}} {{input.city}} {{globals.currentUser.email}}';
  expect(check(text, library)).toEqual([
    {
      ruleId: 'outside-library-scope',
      path: 'components',
      level: 'error',
      from: text.indexOf('components'),
      to: text.indexOf('components') + 10,
      message: "A library query can't read components",
      help: 'It can read constants, globals, input and parameters.',
    },
  ]);
  expect(check('{{queries.getOrders.data}} {{page.handle}} {{variables.count}}', library).map((d) => d.path)).toEqual([
    'queries',
    'page',
    'variables',
  ]);
  expect(check('{{componets.x}}', library)).toEqual([]);
  expect(check('{{components.buton1.value}}')[0].ruleId).toBe('unknown-component');
});

// Break this catches: a wrong choice or query name inside an action call is an Error only in JavaScript editors.
test('checks action choices and query names inside a binding too', () => {
  const binding = { ...field, roots: new Set([...field.roots, 'actions']) };
  expect(check("{{actions.showAlert('sucess', 'hi')}}", binding)).toMatchObject([
    { ruleId: 'invalid-argument-choice', level: 'error', fix: { insert: 'success' } },
  ]);
  expect(check("{{actions.runQuery('getOrdrs')}}", binding)).toMatchObject([
    { ruleId: 'unknown-query', help: 'Did you mean getOrders?' },
  ]);
});

// Break this catches: an Error states the problem and leaves the builder with no next step.
test('gives each Error without a fix a help line saying what to do', () => {
  expect(check('{{components.3f2a9c1e-0000-4000-8000-000000000000.value}}')[0].help).toBe(
    'Pick another one, or remove this reference.'
  );
  expect(check('{{components.modal1.x}}')[0].help).toBe('A component can only read components on its own page.');
  expect(check('{{compnents.button1}}')[0]).toMatchObject({
    help: 'Did you mean components?',
    fix: { label: 'Change to components' },
  });
  expect(check('{{components.zzz}}')[0].help).toBeUndefined();
});
