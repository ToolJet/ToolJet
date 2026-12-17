/** @jest-environment node */
import { LIBRARY_SCOPE } from '@/AppBuilder/_utils/libraryScope';
import { rootsFor, walkReferences } from '../references';

const scope = {
  isModule: false,
  rowNames: ['listItem'],
  paramNames: [],
  queryHasParameters: false,
  libraryNames: ['dayjs'],
};

test('includes runtime roots only where they are available', () => {
  expect(rootsFor({ ...scope, kind: 'binding' })).toEqual(
    new Set(['components', 'queries', 'variables', 'page', 'globals', 'constants', 'moment', '_', 'listItem'])
  );
  expect(rootsFor({ ...scope, kind: 'queryField', isModule: true })).toEqual(
    new Set([
      'components',
      'queries',
      'variables',
      'page',
      'globals',
      'constants',
      'moment',
      '_',
      'listItem',
      'secrets',
      'input',
    ])
  );
  expect([...rootsFor({ ...scope, kind: 'runjs', queryHasParameters: true })]).toEqual(
    expect.arrayContaining(['actions', 'axios', 'setTimeout', 'dayjs', 'parameters'])
  );
  expect(rootsFor({ ...scope, kind: 'runjs' }).has('parameters')).toBe(false);
  // Break this catches: a query field stops offering the query's own parameters.
  expect(rootsFor({ ...scope, kind: 'queryField', queryHasParameters: true }).has('parameters')).toBe(true);
  expect(rootsFor({ ...scope, kind: 'binding', queryHasParameters: true }).has('parameters')).toBe(false);
});

test('gives a library query the library scope, input and parameters, and no app state', () => {
  expect(rootsFor({ ...scope, kind: 'libraryQuery', isModule: true })).toEqual(
    new Set([...LIBRARY_SCOPE, 'input', 'parameters', 'secrets'])
  );
});

test('records ranges for optional, literal and computed member access', () => {
  const [ref] = walkReferences("{{ components['button1']?.text[0].value }}", 'binding');
  expect(ref).toMatchObject({
    namespace: 'components',
    from: 3,
    to: 13,
    segments: [
      { name: 'button1', from: 15, to: 22 },
      { name: 'text', from: 26, to: 30 },
      { name: 0, from: 31, to: 32 },
      { name: 'value', from: 34, to: 39 },
    ],
  });
  const [computed] = walkReferences('components[name].x', 'code');
  expect(computed).toMatchObject({ namespace: 'components', computed: true, segments: [] });
});

test('recognizes bare names and call argument literals without evaluating them', () => {
  expect(walkReferences('{{compnents.buton1}}', 'binding')).toHaveLength(1);
  expect(walkReferences('{{compnents.buton1}}', 'binding')[0]).toMatchObject({
    namespace: 'compnents',
    segments: [{ name: 'buton1' }],
  });
  expect(walkReferences("actions.runQuery('getOrders', {limit: [1, false]}, name)", 'code')[0].call?.args).toEqual([
    { from: 18, to: 27, literal: 'getOrders' },
    { from: 30, to: 49, literal: { limit: [1, false] } },
    { from: 51, to: 55 },
  ]);
});

test('skips local shadows, quoted text and comments, and keeps references outside local scopes', () => {
  const refs = walkReferences(
    `
    let page = 1; page.x;
    function f(components) { components.x; }
    const g = ({queries}) => queries.x;
    'components.x'; \`components.x\`; // components.x
    \`hello \${components.real}\`;
  `,
    'code'
  );
  expect(refs.map(({ namespace, segments }) => [namespace, segments[0]?.name])).toEqual([['components', 'real']]);
});

test('recognizes parenthesized roots outside a catch parameter scope', () => {
  const refs = walkReferences('try {} catch (components) { components.local; } (components).buton1;', 'code');
  expect(refs.map(({ namespace, segments }) => [namespace, segments[0]?.name])).toEqual([['components', 'buton1']]);
});
