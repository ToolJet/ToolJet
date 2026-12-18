import posthogHelper from '@/modules/common/helpers/posthogHelper';
import { buildFieldContext } from '../fieldContext';
import { ignoreWarning, resetBindingWarningIgnores, setBindingWarnings } from '../warningActions';
import { warningPreferences, WARNING_PREFERENCES_KEY } from '../warningPreferences';
import type { CodeHinterDiagnostic } from '../types';

const capture = posthogHelper.captureEvent as jest.Mock;
const context = { ...buildFieldContext({ mode: 'binding' }), appId: 'app-1', buildMode: 'visual' };
const typo: CodeHinterDiagnostic = {
  ruleId: 'unknown-property',
  level: 'warning',
  from: 2,
  to: 8,
  message: 'button1 has no buttonTex to read',
  path: 'components.button1.buttonTex',
  ignorePath: 'components["button-id"].buttonTex',
};

beforeEach(() => capture.mockClear());
afterEach(() => {
  localStorage.removeItem(WARNING_PREFERENCES_KEY);
  warningPreferences.sync(null);
});

// Break this catches: an event carries the message, the path or a name, or fires when nothing changed.
test('reports ignore, switch and reset with rule ids and counts only', () => {
  ignoreWarning(context, typo);
  ignoreWarning(context, typo);
  expect(capture.mock.calls).toEqual([
    [
      'binding_diagnostic_ignored',
      {
        app_id: 'app-1',
        build_mode: 'visual',
        surface: 'property_field',
        rule_id: 'unknown-property',
        level: 'warning',
      },
    ],
  ]);

  capture.mockClear();
  setBindingWarnings(context, false);
  setBindingWarnings(context, false);
  expect(capture.mock.calls).toEqual([
    ['binding_warnings_switched', { app_id: 'app-1', build_mode: 'visual', is_on: false }],
  ]);

  capture.mockClear();
  resetBindingWarningIgnores(context);
  resetBindingWarningIgnores(context);
  expect(capture.mock.calls).toEqual([
    ['binding_ignores_reset', { app_id: 'app-1', build_mode: 'visual', ignored_count: 1 }],
  ]);
});
