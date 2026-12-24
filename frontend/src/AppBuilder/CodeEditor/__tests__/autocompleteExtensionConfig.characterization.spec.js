import { CompletionContext } from '@codemirror/autocomplete';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { sql } from '@codemirror/lang-sql';
import { EditorState } from '@codemirror/state';
import { compareCompletionsToday, getAutocompletion, getSuggestionsForMultiLine } from '../autocompleteExtensionConfig';
import { SAMPLE_HINTS, SAMPLE_WORKFLOW_HINTS } from './fixtures/sampleHints';

const languageSupport = { javascript: javascript(), python: python(), sql: sql() };

const completionLabels = (options) => options.map(({ label }) => label);

const completeMultiline = (input, lang, hints = SAMPLE_HINTS) => {
  const state = EditorState.create({ doc: input, extensions: [languageSupport[lang]] });
  const context = new CompletionContext(state, input.length, true);
  return completionLabels(getSuggestionsForMultiLine(context, hints, hints, lang).options);
};

describe('single-line binding suggestions', () => {
  test.each([
    [
      '{{}}',
      [
        'toUpperCase()',
        'components.button1',
        'components.table1',
        'queries.getOrders',
        'variables.count',
        'page.handle',
        'constants.API_URL',
      ],
    ],
    ['{{comp}}', ['components.button1', 'components.table1']],
    [
      '{{components.}}',
      [
        'toUpperCase()',
        'components.button1',
        'components.table1',
        'components.button1.buttonText',
        'components.table1.data',
      ],
    ],
    ['{{components.button1.}}', ['toUpperCase()', 'components.button1.buttonText']],
    ['{{queries.getOrders.}}', ['toUpperCase()', 'queries.getOrders.data']],
    ['{{queries.getOrders.data}}', ['queries.getOrders.data']],
    ['{{act}}', []],
    ['{{components.table1.selectedRow.address.}}', ['toUpperCase()', 'components.table1.selectedRow.address.city']],
  ])('offers the existing labels for %s', (input, expected) => {
    expect(completionLabels(getAutocompletion(input, 'string', SAMPLE_HINTS, 1, input))).toEqual(expected);
  });

  // The action filter in getAutocompletion also drops component names containing "actions". Still true for the
  // legacy list (Python, CSS, workflows); the new list is held to this in extensions/__tests__/integration/suggestionList.spec.ts.
  test.failing('offers a component whose name contains "actions"', () => {
    const input = '{{components.trans}}';
    expect(completionLabels(getAutocompletion(input, 'string', SAMPLE_HINTS, 1, input))).toContain(
      'components.transactions1'
    );
  });

  // The legacy comparator short-circuits when the section ranks match. The new list orders by label
  // (suggestionList.spec.ts, 'lists values A to Z').
  test.failing('orders options inside one section by label', () => {
    const section = { rank: 1 };
    expect(compareCompletionsToday({ label: 'beta', section }, { label: 'alpha', section })).toBeGreaterThan(0);
  });

  test('compares labels when section ranks differ', () => {
    expect(
      compareCompletionsToday({ label: 'alpha', section: { rank: 1 } }, { label: 'beta', section: { rank: 2 } })
    ).toBeLessThan(0);
  });
});

describe('multi-line suggestions', () => {
  test.each(['javascript', 'python', 'sql'])('offers the existing component names in %s', (lang) => {
    expect(completeMultiline('comp', lang)).toEqual([
      'components.button1',
      'components.transactions1',
      'components.table1',
      'components.button1.buttonText',
      'components.button1.setText()',
      'components.transactions1.value',
      'components.table1.data',
      'components.table1.selectedRow.address.city',
    ]);
  });

  test.each([
    ['javascript', ['map()', 'filter()', 'toUpperCase()']],
    ['python', []],
    ['sql', []],
  ])('keeps the language-specific suggestions in %s', (lang, methods) => {
    expect(completeMultiline('components.button1.', lang)).toEqual([
      ...methods,
      'components.button1.buttonText',
      'components.button1.setText()',
    ]);
    expect(completeMultiline('actions.', lang)).toEqual([...methods, 'actions.showAlert()']);
  });

  test('offers workflow references while typing outside a binding', () => {
    expect(completeMultiline('queries.fetch', 'javascript', SAMPLE_WORKFLOW_HINTS)).toEqual([
      'queries.fetchTickets',
      'queries.fetchTickets.data',
    ]);
  });
});
