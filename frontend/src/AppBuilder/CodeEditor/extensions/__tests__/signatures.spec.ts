import { signatureFromAction, signatureFor } from '../signatures';
import { APP_ACTION_SIGNATURES, QUERY_FUNCTION_SIGNATURES } from '../appActionSignatures';
import { ACTIONS } from '@/AppBuilder/_stores/constants/actions';
import * as widgets from '@tooljet/widget-definitions';

test('maps widget controls to JavaScript argument types and preserves stored handles', () => {
  const action = {
    handle: 'setVisibility',
    displayName: 'Set visibility',
    params: [
      { handle: 'disable', argName: 'visible', type: 'toggle' },
      { handle: 'choice', type: 'select', options: [{ value: 'first' }, { value: 'second' }] },
      { handle: 'limit', type: 'number', optional: true },
    ],
  };
  expect(signatureFromAction(action)).toMatchObject({
    args: [
      { name: 'visible', type: 'boolean' },
      { name: 'choice', type: 'string', oneOf: ['first', 'second'] },
      { name: 'limit', type: 'number', optional: true },
    ],
  });
  expect(action.params[0].handle).toBe('disable');
  expect(signatureFromAction({ handle: 'disable', displayName: 'Disable(deprecated)' }).deprecated).toBe(true);
  expect(signatureFor('missing')).toEqual({});
});

test('covers the public actions and query functions without offering abort', () => {
  expect(Object.keys(APP_ACTION_SIGNATURES).sort()).toEqual([...ACTIONS, 'getVariable', 'getPageVariable'].sort());
  expect(APP_ACTION_SIGNATURES.showAlert.args[0].oneOf).toEqual(['success', 'error', 'info', 'warning']);
  expect(Object.keys(QUERY_FUNCTION_SIGNATURES)).toEqual(['run', 'reset', 'getData', 'getRawData', 'getloadingState']);
});

// Break this catches: the hint for a query's run() shows the internal callbacks argument.
test('leaves the callbacks argument out of the run hint', () => {
  expect(QUERY_FUNCTION_SIGNATURES.run.args.map(({ name }) => name)).toEqual(['parameters']);
});

// Break this catches: a hint reads `setLoading(setLoading)`, or a numeric tab id is flagged as the wrong type.
test('names a self-named argument value and keeps loosely compared ids untyped', () => {
  const setLoading = {
    handle: 'setLoading',
    displayName: 'Set loading',
    params: [{ handle: 'setLoading', type: 'toggle' }],
  };
  expect(signatureFromAction(setLoading).args).toEqual([{ name: 'value', type: 'boolean' }]);
  const tabs = widgets.tabsConfig.actions.find(({ handle }) => handle === 'setTabDisable');
  expect(signatureFromAction(tabs).args.map(({ name, type }) => [name, type])).toEqual([
    ['tabId', 'any'],
    ['value', 'boolean'],
  ]);
  const select = widgets.dropdownV2Config.actions.find(({ handle }) => handle === 'selectOption');
  expect(signatureFromAction(select).args[0].name).toBe('value');
  expect(select.params[0].handle).toBe('select');
});

// Break this catches: a hint shows a stored handle that says the opposite of what the argument does, or a
// deprecated action is offered as current.
test('reads the real definitions: Button argument names and deprecated actions', () => {
  const button = Object.fromEntries(widgets.buttonConfig.actions.map((action) => [action.handle, action]));
  expect(signatureFromAction(button.setVisibility).args).toEqual([{ name: 'visible', type: 'boolean' }]);
  expect(button.setVisibility.params[0].handle).toBe('disable');
  expect(signatureFromAction(button.disable).deprecated).toBe(true);
  expect(signatureFromAction(button.setDisable).deprecated).toBe(false);
  const setChecked = widgets.checkboxConfig.actions.find(({ handle }) => handle === 'setChecked');
  expect(signatureFromAction(setChecked).deprecated).toBe(true);
});

// Break this catches: a widget ships an action whose hint reads `setValue(undefined)`, `setLinkText(setLinkTextState)`
// or `setRangeValue(num1, num2)`.
test('gives every argument of every widget action a readable name', () => {
  const unreadable = Object.values(widgets)
    .filter((widget) => Array.isArray(widget?.actions))
    .flatMap((widget) =>
      widget.actions.flatMap((action) =>
        signatureFromAction(action)
          .args.filter(
            ({ name }) => !name || name === 'undefined' || name === action.handle || /State$|^num\d$/.test(name)
          )
          .map(({ name }) => widget.component + '.' + action.handle + '(' + name + ')')
      )
    );
  expect(unreadable).toEqual([]);
  const link = Object.fromEntries(widgets.linkConfig.actions.map((action) => [action.handle, action]));
  expect(signatureFromAction(link.setLinkText).args[0].name).toBe('text');
  expect(link.setLinkText.params[0].handle).toBe('setLinkTextState');
});
