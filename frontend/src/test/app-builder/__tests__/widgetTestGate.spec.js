const { checkWidgetTests } = require('../widgetTestGate');

const DEFINITION = 'packages/widget-definitions/src/widgets/button.js';
const RUNTIME = 'frontend/src/AppBuilder/Widgets/Button.jsx';
const SPEC = 'frontend/src/AppBuilder/Widgets/Button/__tests__/integration/Button.spec.jsx';

function definition({ properties = ['text'], styles = [], actions = [] } = {}) {
  const keys = (names) => names.map((name) => `    ${name}: { type: 'code' },`).join('\n');
  const handles = actions.map((handle) => `    {\n      handle: '${handle}',\n    },`).join('\n');
  return [
    'export const buttonConfig = {',
    "  name: 'Button',",
    "  component: 'Button',",
    '  properties: {',
    keys(properties),
    '  },',
    '  styles: {',
    keys(styles),
    '  },',
    '  actions: [',
    handles,
    '  ],',
    '};',
    '',
  ].join('\n');
}

function run({ changed, base = {}, head = {}, exclusions = {}, allowNoTestChanges = false }) {
  return checkWidgetTests({
    changedFiles: changed.map(([status, path]) => ({ status, path })),
    readBase: (path) => base[path] ?? null,
    readHead: (path) => head[path] ?? null,
    exclusions,
    allowNoTestChanges,
  });
}

describe('widget test gate — changed widget code needs a changed test', () => {
  test('passes a change that touches no widget code', () => {
    expect(run({ changed: [['modified', 'frontend/src/_ui/Button/index.js']] }).errors).toEqual([]);
  });

  test('fails a widget runtime change that changes no test', () => {
    const { errors } = run({ changed: [['modified', RUNTIME]] });

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(RUNTIME);
    expect(errors[0]).toContain('no-tests-needed');
  });

  test('fails a widget definition change that changes no test', () => {
    const source = definition();
    const { errors } = run({
      changed: [['modified', DEFINITION]],
      base: { [DEFINITION]: source },
      head: { [DEFINITION]: source.replace("name: 'Button'", "name: 'Button '") },
    });

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(DEFINITION);
  });

  test('fails a shared widget-definitions change (universal props) that changes no test', () => {
    expect(run({ changed: [['modified', 'packages/widget-definitions/src/utils.js']] }).errors).toHaveLength(1);
  });

  test('passes a widget runtime change that also changes a Jest spec', () => {
    const { errors } = run({
      changed: [
        ['modified', RUNTIME],
        ['modified', SPEC],
      ],
      head: { [SPEC]: '' },
    });

    expect(errors).toEqual([]);
  });

  test('passes a widget runtime change that also adds a Cypress spec', () => {
    const cypressSpec = 'cypress-tests/cypress/e2e/happyPath/appbuilder/button.cy.js';
    const { errors } = run({
      changed: [
        ['modified', RUNTIME],
        ['added', cypressSpec],
      ],
      head: { [cypressSpec]: '' },
    });

    expect(errors).toEqual([]);
  });

  test('does not count a removed test as a test change', () => {
    expect(
      run({
        changed: [
          ['modified', RUNTIME],
          ['removed', SPEC],
        ],
      }).errors
    ).toHaveLength(1);
  });

  test('does not require tests for a removed widget file', () => {
    expect(run({ changed: [['removed', RUNTIME]] }).errors).toEqual([]);
  });

  test('treats stylesheets and docs under Widgets as non-code', () => {
    const changed = [
      ['modified', 'frontend/src/AppBuilder/Widgets/Button/style.scss'],
      ['modified', 'frontend/src/AppBuilder/Widgets/Button/README.md'],
    ];

    expect(run({ changed }).errors).toEqual([]);
  });

  test('does not treat a test helper under Widgets __tests__ as widget code', () => {
    const helper = 'frontend/src/AppBuilder/Widgets/Date/__tests__/integration/sharedDateStyles.js';

    expect(run({ changed: [['modified', helper]], head: { [helper]: '' } }).errors).toEqual([]);
  });

  test('the no-tests-needed override lets a code-only change through', () => {
    const { errors, notes } = run({ changed: [['modified', RUNTIME]], allowNoTestChanges: true });

    expect(errors).toEqual([]);
    expect(notes.join('\n')).toContain(RUNTIME);
  });
});

describe('widget test gate — a new widget key needs a test that mentions it', () => {
  test('fails a new property that no changed test mentions', () => {
    const { errors } = run({
      changed: [
        ['modified', DEFINITION],
        ['modified', SPEC],
      ],
      base: { [DEFINITION]: definition() },
      head: { [DEFINITION]: definition({ properties: ['text', 'iconAlign'] }), [SPEC]: 'unrelated test' },
    });

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('Button');
    expect(errors[0]).toContain('properties.iconAlign');
  });

  test('passes a new property that a changed test mentions', () => {
    const { errors } = run({
      changed: [
        ['modified', DEFINITION],
        ['modified', SPEC],
      ],
      base: { [DEFINITION]: definition() },
      head: {
        [DEFINITION]: definition({ properties: ['text', 'iconAlign'] }),
        [SPEC]: "setProperty('iconAlign', 'right')",
      },
    });

    expect(errors).toEqual([]);
  });

  test('checks new styles and new component-specific actions too', () => {
    const { errors } = run({
      changed: [
        ['modified', DEFINITION],
        ['modified', SPEC],
      ],
      base: { [DEFINITION]: definition() },
      head: { [DEFINITION]: definition({ styles: ['iconColor'], actions: ['setIcon'] }), [SPEC]: '' },
    });

    expect(errors).toHaveLength(2);
    expect(errors.join('\n')).toContain('styles.iconColor');
    expect(errors.join('\n')).toContain('actions.setIcon');
  });

  test('matches whole words only, so textColor does not cover a new text key', () => {
    const { errors } = run({
      changed: [
        ['added', DEFINITION],
        ['modified', SPEC],
      ],
      head: { [DEFINITION]: definition(), [SPEC]: 'expect(textColor).toBe(1)' },
    });

    expect(errors.join('\n')).toContain('properties.text');
  });

  test('does not count a mention in a removed test', () => {
    const { errors } = run({
      changed: [
        ['modified', DEFINITION],
        ['removed', SPEC],
      ],
      base: { [DEFINITION]: definition(), [SPEC]: 'iconAlign' },
      head: { [DEFINITION]: definition({ properties: ['text', 'iconAlign'] }) },
    });

    expect(errors.join('\n')).toContain('properties.iconAlign');
  });

  test('ignores keys that already existed at the base', () => {
    const { errors } = run({
      changed: [
        ['modified', DEFINITION],
        ['modified', SPEC],
      ],
      base: { [DEFINITION]: definition({ properties: ['text', 'iconAlign'] }) },
      head: { [DEFINITION]: definition({ properties: ['text', 'iconAlign'] }), [SPEC]: '' },
    });

    expect(errors).toEqual([]);
  });

  test('checks every key of a newly added widget definition', () => {
    const { errors } = run({
      changed: [
        ['added', DEFINITION],
        ['modified', SPEC],
      ],
      head: { [DEFINITION]: definition({ properties: ['text', 'iconAlign'] }), [SPEC]: 'text' },
    });

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('properties.iconAlign');
  });

  test('accepts a new key listed in the exclusions for that widget', () => {
    const { errors } = run({
      changed: [
        ['modified', DEFINITION],
        ['modified', SPEC],
      ],
      base: { [DEFINITION]: definition() },
      head: { [DEFINITION]: definition({ styles: ['iconColor'] }), [SPEC]: '' },
      exclusions: { Button: { 'styles.iconColor': 'computed CSS, covered by the Cypress style suite' } },
    });

    expect(errors).toEqual([]);
  });

  test('accepts a new key listed in the exclusions for every widget', () => {
    const { errors } = run({
      changed: [
        ['added', DEFINITION],
        ['modified', SPEC],
      ],
      head: { [DEFINITION]: definition(), [SPEC]: '' },
      exclusions: { '*': { 'properties.text': 'platform-owned' } },
    });

    expect(errors).toEqual([]);
  });

  test('the no-tests-needed override does not waive a new key', () => {
    const { errors } = run({
      changed: [['modified', DEFINITION]],
      base: { [DEFINITION]: definition() },
      head: { [DEFINITION]: definition({ properties: ['text', 'iconAlign'] }) },
      allowNoTestChanges: true,
    });

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('properties.iconAlign');
  });
});

describe('widget test gate — exclusions file', () => {
  test('rejects an exclusion without a reason', () => {
    const { errors } = run({ changed: [], exclusions: { Button: { 'styles.iconColor': '  ' } } });

    expect(errors).toEqual(['Exclusion Button › styles.iconColor needs a reason']);
  });
});
