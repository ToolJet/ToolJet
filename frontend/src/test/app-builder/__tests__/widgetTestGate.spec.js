const { checkWidgetTests, surfaceKeys } = require('../widgetTestGate');

const DEFINITION = 'packages/widget-definitions/src/widgets/button.js';
const RUNTIME = 'frontend/src/AppBuilder/Widgets/Button.jsx';
const SPEC = 'frontend/src/AppBuilder/Widgets/Button/__tests__/integration/Button.spec.jsx';
const TABS_SPEC = 'frontend/src/AppBuilder/Widgets/Tabs/__tests__/integration/Tabs.spec.jsx';
const SERVER_SPEC = 'server/test/modules/apps/apps.spec.ts';

function definition({ component = 'Button', properties = ['text'], styles = [], events = [], actions = [] } = {}) {
  const section = (names) => Object.fromEntries(names.map((name) => [name, { type: 'code' }]));
  return {
    name: component,
    component,
    properties: section(properties),
    styles: section(styles),
    events: section(events),
    actions: actions.map((handle) => ({ handle })),
  };
}

// base/head map a definition path to its exported config; tests maps a test path to its source.
function run({ changed, base = {}, head = {}, tests = {}, exclusions = {}, allowNoTestChanges = false }) {
  const sides = { base, head };
  return checkWidgetTests({
    changedFiles: changed.map(([status, path]) => ({ status, path })),
    loadDefinition: (path, side) => (sides[side][path] ? [sides[side][path]] : null),
    readTest: (path) => tests[path] ?? '',
    exclusions,
    allowNoTestChanges,
  });
}

describe('widget test gate — surface keys', () => {
  test('lists the keys of every surface section and the action handles', () => {
    const config = {
      ...definition({ properties: ['text'], styles: ['textColor'], events: ['onClick'], actions: ['setText'] }),
      exposedVariables: { value: '' },
      others: { showOnMobile: { type: 'toggle' } },
      validation: { mandatory: { type: 'toggle' } },
      definition: { properties: { text: { value: 'Button' } } },
    };

    expect(surfaceKeys(config).sort()).toEqual(
      [
        'actions.setText',
        'events.onClick',
        'exposedVariables.value',
        'others.showOnMobile',
        'properties.text',
        'styles.textColor',
        'validation.mandatory',
      ].sort()
    );
  });
});

describe('widget test gate — changed widget code needs a changed test for that widget', () => {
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
    const { errors } = run({
      changed: [['modified', DEFINITION]],
      base: { [DEFINITION]: definition() },
      head: { [DEFINITION]: { ...definition(), displayName: 'Button 2' } },
    });

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(DEFINITION);
  });

  test('passes a widget runtime change that also changes a spec in that widget folder', () => {
    expect(
      run({
        changed: [
          ['modified', RUNTIME],
          ['modified', SPEC],
        ],
      }).errors
    ).toEqual([]);
  });

  test('passes a widget runtime change that also adds a Cypress spec whose path names the widget', () => {
    const cypressSpec = 'cypress-tests/cypress/e2e/happyPath/appbuilder/components/button/buttonHappyPath.cy.js';

    expect(
      run({
        changed: [
          ['modified', RUNTIME],
          ['added', cypressSpec],
        ],
      }).errors
    ).toEqual([]);
  });

  test('fails a widget change when the only changed test belongs to another widget', () => {
    const { errors } = run({
      changed: [
        ['modified', RUNTIME],
        ['modified', TABS_SPEC],
      ],
    });

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('Button');
  });

  test('fails a widget change when the only changed test is outside App Builder', () => {
    const tabsDefinition = 'packages/widget-definitions/src/widgets/tabs.js';
    const { errors } = run({
      changed: [
        ['modified', tabsDefinition],
        ['modified', 'server/test/modules/apps/tabs.spec.ts'],
      ],
      base: { [tabsDefinition]: definition({ component: 'Tabs' }) },
      head: { [tabsDefinition]: { ...definition({ component: 'Tabs' }), displayName: 'Tabs 2' } },
    });

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('Tabs');
  });

  test('matches a definition by its component type when the file name differs', () => {
    const ratingDefinition = 'packages/widget-definitions/src/widgets/rating.js';
    const ratingSpec = 'frontend/src/AppBuilder/Widgets/Rating/__tests__/integration/StarRating.spec.jsx';

    expect(
      run({
        changed: [
          ['modified', ratingDefinition],
          ['modified', ratingSpec],
        ],
        base: { [ratingDefinition]: definition({ component: 'StarRating' }) },
        head: { [ratingDefinition]: { ...definition({ component: 'StarRating' }), displayName: 'Rating' } },
      }).errors
    ).toEqual([]);
  });

  test('matches a runtime file named differently from its widget through the alias map', () => {
    const toggleSpec = 'frontend/src/AppBuilder/Widgets/__tests__/integration/ToggleSwitchV2.spec.jsx';

    expect(
      run({
        changed: [
          ['modified', 'frontend/src/AppBuilder/Widgets/ToggleV2.jsx'],
          ['modified', toggleSpec],
        ],
      }).errors
    ).toEqual([]);
  });

  test('counts a spec in an aliased folder for that widget’s definition', () => {
    const tableDefinition = 'packages/widget-definitions/src/widgets/table.js';
    const tableSpec = 'frontend/src/AppBuilder/Widgets/NewTable/__tests__/footerPlan.spec.js';

    expect(
      run({
        changed: [
          ['modified', tableDefinition],
          ['modified', tableSpec],
        ],
        base: { [tableDefinition]: definition({ component: 'Table' }) },
        head: { [tableDefinition]: { ...definition({ component: 'Table' }), displayName: 'Table 2' } },
      }).errors
    ).toEqual([]);
  });

  test('needs a test for each changed widget', () => {
    const { errors } = run({
      changed: [
        ['modified', RUNTIME],
        ['modified', 'frontend/src/AppBuilder/Widgets/Tabs/Tabs.jsx'],
        ['modified', SPEC],
      ],
    });

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('Tabs');
  });

  test('passes shared widget code with any changed App Builder test', () => {
    const changed = [
      ['modified', 'packages/widget-definitions/src/utils.js'],
      ['modified', 'frontend/src/AppBuilder/Widgets/BaseComponents/Label.jsx'],
      ['modified', 'frontend/src/AppBuilder/AppCanvas/__tests__/integration/RenderWidgetTooltip.spec.jsx'],
    ];

    expect(run({ changed }).errors).toEqual([]);
  });

  test('fails shared widget code when the only changed test is outside App Builder', () => {
    const { errors } = run({
      changed: [
        ['modified', 'frontend/src/AppBuilder/Widgets/componentUtils.js'],
        ['modified', SERVER_SPEC],
      ],
    });

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('componentUtils.js');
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

    expect(run({ changed: [['modified', helper]] }).errors).toEqual([]);
  });

  test('the no-tests-needed override lets a code-only change through', () => {
    const { errors, notes } = run({ changed: [['modified', RUNTIME]], allowNoTestChanges: true });

    expect(errors).toEqual([]);
    expect(notes.join('\n')).toContain(RUNTIME);
  });
});

describe('widget test gate — a new widget key needs a test of that widget that mentions it', () => {
  test('fails a new property that no changed test mentions', () => {
    const { errors } = run({
      changed: [
        ['modified', DEFINITION],
        ['modified', SPEC],
      ],
      base: { [DEFINITION]: definition() },
      head: { [DEFINITION]: definition({ properties: ['text', 'iconAlign'] }) },
      tests: { [SPEC]: 'unrelated test' },
    });

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('Button');
    expect(errors[0]).toContain('properties.iconAlign');
  });

  test('passes a new property that a changed test of that widget mentions', () => {
    const { errors } = run({
      changed: [
        ['modified', DEFINITION],
        ['modified', SPEC],
      ],
      base: { [DEFINITION]: definition() },
      head: { [DEFINITION]: definition({ properties: ['text', 'iconAlign'] }) },
      tests: { [SPEC]: "setProperty('iconAlign', 'right')" },
    });

    expect(errors).toEqual([]);
  });

  test('does not count a mention in another widget’s changed test', () => {
    const { errors } = run({
      changed: [
        ['modified', DEFINITION],
        ['modified', SPEC],
        ['modified', TABS_SPEC],
      ],
      base: { [DEFINITION]: definition() },
      head: { [DEFINITION]: definition({ properties: ['text', 'iconAlign'] }) },
      tests: { [SPEC]: 'unrelated test', [TABS_SPEC]: "setProperty('iconAlign', 'right')" },
    });

    expect(errors.join('\n')).toContain('properties.iconAlign');
  });

  test('does not count a mention that is only in a comment', () => {
    const { errors } = run({
      changed: [
        ['modified', DEFINITION],
        ['modified', SPEC],
      ],
      base: { [DEFINITION]: definition() },
      head: { [DEFINITION]: definition({ properties: ['text', 'iconAlign'], styles: ['iconColor'] }) },
      tests: { [SPEC]: '// iconAlign is covered later\n/* iconColor\n is too */\nrender()' },
    });

    expect(errors).toHaveLength(2);
  });

  test('checks new events, styles and component-specific actions too', () => {
    const { errors } = run({
      changed: [
        ['modified', DEFINITION],
        ['modified', SPEC],
      ],
      base: { [DEFINITION]: definition() },
      head: { [DEFINITION]: definition({ styles: ['iconColor'], events: ['onHover'], actions: ['setIcon'] }) },
    });

    expect(errors).toHaveLength(3);
    expect(errors.join('\n')).toContain('styles.iconColor');
    expect(errors.join('\n')).toContain('events.onHover');
    expect(errors.join('\n')).toContain('actions.setIcon');
  });

  test('matches whole words only, so textColor does not cover a new text key', () => {
    const { errors } = run({
      changed: [
        ['added', DEFINITION],
        ['modified', SPEC],
      ],
      head: { [DEFINITION]: definition() },
      tests: { [SPEC]: 'expect(textColor).toBe(1)' },
    });

    expect(errors.join('\n')).toContain('properties.text');
  });

  test('ignores keys that already existed at the base', () => {
    const { errors } = run({
      changed: [
        ['modified', DEFINITION],
        ['modified', SPEC],
      ],
      base: { [DEFINITION]: definition({ properties: ['text', 'iconAlign'] }) },
      head: { [DEFINITION]: definition({ properties: ['text', 'iconAlign'] }) },
    });

    expect(errors).toEqual([]);
  });

  test('checks every key of a newly added widget definition', () => {
    const { errors } = run({
      changed: [
        ['added', DEFINITION],
        ['modified', SPEC],
      ],
      head: { [DEFINITION]: definition({ properties: ['text', 'iconAlign'] }) },
      tests: { [SPEC]: 'text' },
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
      head: { [DEFINITION]: definition({ styles: ['iconColor'] }) },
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
      head: { [DEFINITION]: definition() },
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
