/**
 * MultiselectV2 — Remove duplicate options.
 *
 * Contract: `frontend/ee/test/app-builder/widgets/MultiselectV2/TESTING.md`
 * (scenarios MultiselectV2-DEDUP-*, decisions D-22 to D-31).
 *
 * With the setting on, the first option per value (strict comparison) stays and
 * later copies are removed. This runs on the full written list, hidden options
 * included, before hidden options are dropped and before sorting.
 */
import { cleanup, screen } from '@testing-library/react';
import { binding, drain, option } from '@/AppBuilder/Widgets/__tests__/integration/widgetHarness';
import useStore from '@/AppBuilder/_stores/store';
import { createMultiselectHarness, schemaOption } from './multiselectV2Harness';

const harness = createMultiselectHarness();

const ON = binding('{{true}}');
const EMPTY_SELECTION = { values: binding('{{[]}}') };
const DUPLICATES = [option('Apple', 1), option('Apricot', 1), option('Banana', 2)];

const countOnSelect = () => [
  {
    id: 'evt-on-select',
    index: 0,
    sourceId: 'ms1',
    name: 'evt-on-select',
    target: 'component',
    event: {
      eventId: 'onSelect',
      actionId: 'set-custom-variable',
      key: 'selectCount',
      value: '{{(variables.selectCount ?? 0) + 1}}',
    },
  },
];
const selectCount = () => useStore.getState().getVariable('selectCount', 'canvas') ?? 0;

async function openMenu() {
  await harness.session.user.click(screen.getByRole('combobox'));
  await drain();
}

const allRows = () => screen.queryAllByRole('option').map((r) => r.textContent);
/** Option rows without the synthetic select-all row. */
const optionRows = () => allRows().filter((text) => !text.startsWith('Select all'));
function row(text) {
  const found = screen
    .getAllByRole('option')
    .find((candidate) => candidate.textContent === text || candidate.textContent.startsWith(text));
  if (!found) throw new Error(`no option row rendering "${text}" (rows: ${JSON.stringify(allRows())})`);
  return found;
}
const clickRow = async (text) => {
  await harness.session.user.click(row(text));
  await drain();
};
const valueSummary = () => document.querySelector('#options');
const searchBox = () => screen.queryByPlaceholderText('Search');

/** Static options as the inspector saves them, or the same rows as a resolved `schema`. */
function sourceProps(source, rows) {
  if (source === 'static') return { options: { value: rows } };
  const plain = rows.map((r) =>
    schemaOption(r.label, r.value, {
      visible: r.visible.value === '{{true}}',
      disable: r.disable.value === '{{true}}',
      isDefault: r.default.value === '{{true}}',
      caption: r.caption,
    })
  );
  return { advanced: binding('{{true}}'), schema: binding(`{{${JSON.stringify(plain)}}}`) };
}

function remount() {
  cleanup();
  harness.teardown();
  harness.setup();
}

describe('MultiselectV2: remove duplicate options, in an app saved before the setting existed', () => {
  // No registered seeding: the definition holds only the harness keys, so
  // `removeDuplicateOptions` is absent, as in every app saved before it shipped.
  const savedAppHarness = createMultiselectHarness({ seedFromRegisteredDefinition: false });
  beforeEach(savedAppHarness.setup);
  afterEach(savedAppHarness.teardown);

  test('[MultiselectV2-DEDUP-001] a missing setting keeps every option, duplicates included', async () => {
    // Break this catches: treating a missing setting as on, which would
    // silently drop options from every existing app after the upgrade.
    savedAppHarness.render({ properties: { ...EMPTY_SELECTION, options: { value: DUPLICATES } } });
    await drain();
    await savedAppHarness.session.user.click(screen.getByRole('combobox'));
    await drain();

    expect(optionRows()).toEqual(['Apple', 'Apricot', 'Banana']);
    expect(savedAppHarness.exposed().options).toEqual([
      { label: 'Apple', value: 1, caption: null },
      { label: 'Apricot', value: 1, caption: null },
      { label: 'Banana', value: 2, caption: null },
    ]);
  });
});

describe('MultiselectV2: remove duplicate options', () => {
  beforeEach(harness.setup);
  afterEach(harness.teardown);

  test('[MultiselectV2-DEDUP-001] the setting turned off keeps every option, duplicates included', async () => {
    // Break this catches: reading the setting by presence instead of value,
    // so a saved `{{false}}` still removes options.
    harness.render({
      properties: { ...EMPTY_SELECTION, options: { value: DUPLICATES }, removeDuplicateOptions: binding('{{false}}') },
    });
    await drain();
    await openMenu();

    expect(optionRows()).toEqual(['Apple', 'Apricot', 'Banana']);
    expect(harness.exposed().options).toEqual([
      { label: 'Apple', value: 1, caption: null },
      { label: 'Apricot', value: 1, caption: null },
      { label: 'Banana', value: 2, caption: null },
    ]);
  });

  test.each(['static', 'dynamic'])(
    '[MultiselectV2-DEDUP-002] with %s options, the first option per value stays, compared strictly',
    async (source) => {
      // Break this catches: keeping the last copy instead of the first,
      // comparing loosely so 1 and '1' collapse, de-duplicating only one of the
      // two option sources, or searching the raw list.
      harness.render({
        properties: {
          ...EMPTY_SELECTION,
          ...sourceProps(source, [option('Apple', 1), option('Apricot', 1), option('One', '1'), option('Banana', 2)]),
          showAllOption: binding('{{true}}'),
          removeDuplicateOptions: ON,
        },
      });
      await drain();
      await openMenu();

      expect(allRows()[0]).toMatch(/^Select all/);
      expect(optionRows()).toEqual(['Apple', 'One', 'Banana']);
      expect(harness.exposed().options).toEqual([
        { label: 'Apple', value: 1, caption: null },
        { label: 'One', value: '1', caption: null },
        { label: 'Banana', value: 2, caption: null },
      ]);

      await harness.session.user.type(searchBox(), 'Apr');
      await drain();
      expect(optionRows()).toEqual([]);
    }
  );

  test('[MultiselectV2-DEDUP-003] a hidden first copy still removes the visible copies after it', async () => {
    // Break this catches: dropping hidden options before removing duplicates,
    // which would bring the later visible copy back (D-24).
    harness.render({
      properties: {
        ...EMPTY_SELECTION,
        options: { value: [option('Apple', 1, { visible: false }), option('Apricot', 1), option('Banana', 2)] },
        removeDuplicateOptions: ON,
      },
    });
    await drain();
    await openMenu();

    expect(optionRows()).toEqual(['Banana']);
    expect(harness.exposed().options).toEqual([{ label: 'Banana', value: 2, caption: null }]);
  });

  test('[MultiselectV2-DEDUP-003] the first written copy stays even when sorting would put another first', async () => {
    // Break this catches: removing duplicates after sorting, which keeps
    // whichever copy sorts first instead of the one written first.
    harness.render({
      properties: {
        ...EMPTY_SELECTION,
        options: { value: [option('Banana', 1), option('Apple', 1), option('Avocado', 2)] },
        sort: binding('asc'),
        removeDuplicateOptions: ON,
      },
    });
    await drain();
    await openMenu();

    expect(optionRows()).toEqual(['Avocado', 'Banana']);
    expect(harness.exposed().options).toEqual([
      { label: 'Avocado', value: 2, caption: null },
      { label: 'Banana', value: 1, caption: null },
    ]);
  });

  test('[MultiselectV2-DEDUP-004] a disabled first copy wins and behaves as any disabled option', async () => {
    // Break this catches: preferring an enabled later copy, which makes a
    // value the builder disabled clickable again.
    harness.render({
      properties: {
        ...EMPTY_SELECTION,
        options: { value: [option('Apple', 1, { disable: true }), option('Apricot', 1), option('Banana', 2)] },
        showAllOption: binding('{{true}}'),
        removeDuplicateOptions: ON,
      },
    });
    await drain();
    await openMenu();

    expect(optionRows()).toEqual(['Apple', 'Banana']);
    expect(row('Apple')).toHaveAttribute('aria-disabled', 'true');

    await clickRow('Apple');
    expect(harness.exposed().values).toEqual([]);

    await clickRow('Select all');
    expect(harness.exposed().values).toEqual([1, 2]);
  });

  test('[MultiselectV2-DEDUP-005] with dynamic options, a removed copy marked default selects nothing', async () => {
    // Break this catches: reading defaults from the raw `schema`, so a removed
    // copy still pre-selects its value (D-27).
    harness.render({
      properties: {
        ...sourceProps('dynamic', [option('Apple', 1), option('Apricot', 1, { isDefault: true }), option('Banana', 2)]),
        removeDuplicateOptions: ON,
      },
    });
    await drain();

    expect(harness.exposed().values).toEqual([]);
    expect(harness.exposed().selectedOptions).toEqual([]);
  });

  test('[MultiselectV2-DEDUP-005] with manual options, a default value selects the kept copy unless it is hidden', async () => {
    // Break this catches: matching `values` against the raw list, which selects
    // a removed copy (or both copies) instead of the kept one (D-31).
    harness.render({
      properties: { values: binding('{{[1]}}'), options: { value: DUPLICATES }, removeDuplicateOptions: ON },
    });
    await drain();

    expect(harness.exposed().values).toEqual([1]);
    expect(harness.exposed().selectedOptions).toEqual([{ label: 'Apple', value: 1, caption: null }]);

    remount();
    harness.render({
      properties: {
        values: binding('{{[1]}}'),
        options: { value: [option('Apple', 1, { visible: false }), option('Apricot', 1), option('Banana', 2)] },
        removeDuplicateOptions: ON,
      },
    });
    await drain();

    expect(harness.exposed().values).toEqual([]);
    expect(harness.exposed().selectedOptions).toEqual([]);
  });

  test('[MultiselectV2-DEDUP-006] selecting and deselecting a value uses its one kept row', async () => {
    // Break this catches: a second row surviving, so one click marks both
    // copies selected and the next removes both.
    harness.render({
      properties: {
        ...EMPTY_SELECTION,
        options: {
          value: [option('Apple', 1, { caption: 'a' }), option('Apricot', 1, { caption: 'b' }), option('Banana', 2)],
        },
        removeDuplicateOptions: ON,
      },
      events: countOnSelect(),
    });
    await drain();
    await openMenu();

    expect(optionRows()).toEqual(['Applea', 'Banana']);

    await clickRow('Apple');
    expect(harness.exposed().values).toEqual([1]);
    expect(harness.exposed().selectedOptions).toEqual([{ label: 'Apple', value: 1, caption: 'a' }]);
    expect(valueSummary()).toHaveTextContent('Apple');
    expect(selectCount()).toBe(1);

    await clickRow('Apple');
    expect(harness.exposed().values).toEqual([]);
    expect(selectCount()).toBe(2);
  });

  test('[MultiselectV2-DEDUP-007] select-all, the all-selected label and the limit count the kept options', async () => {
    // Break this catches: counting the raw list, so select-all adds a value
    // twice, a full selection never reads as full, or a limit equal to the
    // kept count still disables select-all.
    harness.render({
      properties: {
        ...EMPTY_SELECTION,
        options: { value: DUPLICATES },
        showAllOption: binding('{{true}}'),
        removeDuplicateOptions: ON,
      },
    });
    await drain();
    await openMenu();
    await clickRow('Select all');

    expect(harness.exposed().values).toEqual([1, 2]);
    expect(valueSummary()).toHaveTextContent('All items are selected.');

    remount();
    harness.render({ properties: { ...EMPTY_SELECTION, options: { value: DUPLICATES }, removeDuplicateOptions: ON } });
    await drain();
    await openMenu();
    await clickRow('Apple');
    await clickRow('Banana');

    expect(harness.exposed().values).toEqual([1, 2]);
    expect(valueSummary()).toHaveTextContent('All items are selected.');

    remount();
    harness.render({
      properties: {
        ...EMPTY_SELECTION,
        options: { value: DUPLICATES },
        showAllOption: binding('{{true}}'),
        maxLimit: binding('{{2}}'),
        removeDuplicateOptions: ON,
      },
    });
    await drain();
    await openMenu();

    expect(row('Select all')).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('[MultiselectV2-DEDUP-008] the selection actions add and remove the kept copy once', async () => {
    // Break this catches: `selectOptions` adding every option with the value,
    // so one call publishes the value twice.
    harness.render({ properties: { ...EMPTY_SELECTION, options: { value: DUPLICATES }, removeDuplicateOptions: ON } });
    await drain();

    await harness.act('selectOptions', [1]);
    expect(harness.exposed().values).toEqual([1]);
    expect(harness.exposed().selectedOptions).toEqual([{ label: 'Apple', value: 1, caption: null }]);

    await harness.act('deselectOptions', [1]);
    expect(harness.exposed().values).toEqual([]);
  });

  test('[MultiselectV2-DEDUP-009] changing the setting keeps a still-present value and drops one that left', async () => {
    // Break this catches: keeping the removed copy's object in the selection,
    // so the summary and `selectedOptions` show a copy that is no longer listed.
    harness.render({
      properties: { ...EMPTY_SELECTION, options: { value: DUPLICATES }, removeDuplicateOptions: binding('{{false}}') },
    });
    await drain();
    await openMenu();
    await clickRow('Apricot');
    expect(harness.exposed().selectedOptions).toEqual([{ label: 'Apricot', value: 1, caption: null }]);

    await harness.session.store.act(() => {
      harness.setComponentProperty('ms1', 'removeDuplicateOptions', '{{true}}', 'properties');
    });
    await drain();

    expect(harness.exposed().options).toEqual([
      { label: 'Apple', value: 1, caption: null },
      { label: 'Banana', value: 2, caption: null },
    ]);
    expect(harness.exposed().values).toEqual([1]);
    expect(harness.exposed().selectedOptions).toEqual([{ label: 'Apple', value: 1, caption: null }]);

    remount();
    harness.render({
      properties: {
        ...EMPTY_SELECTION,
        options: { value: [option('Apple', 1, { visible: false }), option('Apricot', 1), option('Banana', 2)] },
        removeDuplicateOptions: binding('{{false}}'),
      },
    });
    await drain();
    await openMenu();
    await clickRow('Apricot');
    expect(harness.exposed().values).toEqual([1]);

    await harness.session.store.act(() => {
      harness.setComponentProperty('ms1', 'removeDuplicateOptions', '{{true}}', 'properties');
    });
    await drain();

    expect(harness.exposed().options).toEqual([{ label: 'Banana', value: 2, caption: null }]);
    expect(harness.exposed().values).toEqual([]);
  });
});
