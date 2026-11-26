import { signatureFromAction, signatureFor } from '../signatures';
import { APP_ACTION_SIGNATURES, QUERY_FUNCTION_SIGNATURES } from '../appActionSignatures';
import { ACTIONS } from '@/AppBuilder/_stores/constants/actions';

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
