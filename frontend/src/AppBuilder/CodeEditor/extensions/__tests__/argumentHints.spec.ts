import { javascript } from '@codemirror/lang-javascript';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { componentDefinition, seedApp } from '@/test/app-builder/seed';
import { argumentTooltip } from '../argumentHints';
import { buildFieldContext } from '../fieldContext';

beforeEach(() =>
  seedApp({
    button: componentDefinition('button', 'button1', 'Button'),
    table: componentDefinition('table', 'table1', 'Table'),
  })
);

function hint(text: string, mode: 'binding' | 'code' = 'code', anchor = text.length) {
  const state = EditorState.create({ doc: text, selection: { anchor }, extensions: javascript() });
  const tooltip = argumentTooltip(state, buildFieldContext({ mode, lang: 'javascript' }));
  if (!tooltip) return null;
  const view = new EditorView({ state });
  try {
    return tooltip.create(view).dom;
  } finally {
    view.destroy();
  }
}

// Break this catches: a component action gets no hint, or the hint names the stored handle in place of the argument.
test('shows a component action with its argument names', () => {
  expect(hint('components.button1.setText(')).toHaveTextContent('setText(text)');
  const visibility = hint('components.button1.setVisibility(');
  expect(visibility).toHaveTextContent('setVisibility(visible)');
  expect(visibility?.querySelector('strong')).toHaveTextContent('visible');
});

// Break this catches: the first argument's choices are missing, or stay on screen for the second argument.
test('lists the choices of the argument under the cursor only', () => {
  const chips = (text: string) =>
    Array.from(hint(text)?.querySelectorAll('code') ?? []).map((chip) => chip.textContent);
  expect(chips('actions.showAlert(')).toEqual(['success', 'error', 'info', 'warning']);
  expect(hint('actions.showAlert(')?.querySelector('.codehinter-sig-choices span')).toHaveTextContent('alertType');
  expect(chips("actions.showAlert('success', ")).toEqual([]);
});

// Break this catches: a hint opens in a `{{ }}` field, where actions cannot be called, or for a function nobody
// described.
test('shows nothing in a binding or for a function with no signature', () => {
  expect(hint('{{components.button1.setText(}}', 'binding', 29)).toBeNull();
  expect(hint('components.table1.resetChanges(')).toBeNull();
  expect(hint('myHelper(')).toBeNull();
});

// Break this catches: the hint stays open after the call is finished.
test('closes once the cursor leaves the parentheses', () => {
  const text = "components.button1.setText('a'); ";
  expect(hint(text, 'code', text.indexOf("'a'") + 1)).not.toBeNull();
  expect(hint(text, 'code', text.indexOf(')') + 1)).toBeNull();
  expect(hint(text)).toBeNull();
  expect(hint(text, 'code', text.indexOf('('))).toBeNull();
});

// Break this catches: a deprecated action reads as current in its hint.
test('marks a deprecated action', () => {
  expect(hint('components.button1.disable(')).toHaveTextContent('Deprecated');
  expect(hint('components.button1.setDisable(')).not.toHaveTextContent('Deprecated');
});
