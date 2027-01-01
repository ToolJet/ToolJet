import { createDiagnosticTracker } from '../analytics';
import type { CodeHinterDiagnostic } from '../types';

test('deduplicates diagnostics across mounts and sends only allowed properties', () => {
  sessionStorage.clear();
  const capture = jest.fn();
  const meta = {
    appId: 'app',
    buildMode: 'visual',
    surface: 'property_field' as const,
    fieldKey: 'value',
    entityId: 'component-id',
  };
  const diagnostic: CodeHinterDiagnostic = {
    ruleId: 'unknown-component',
    level: 'error',
    from: 2,
    to: 8,
    message: 'internalName',
    path: 'components.internalName',
  };

  createDiagnosticTracker(meta, capture).afterRun([diagnostic], 'other', true);
  const tracker = createDiagnosticTracker(meta, capture);
  tracker.afterRun([diagnostic], 'other', true);
  expect(capture.mock.calls).toEqual([
    [
      'binding_diagnostic_shown',
      {
        app_id: 'app',
        build_mode: 'visual',
        surface: 'property_field',
        rule_id: 'unknown-component',
        level: 'error',
      },
    ],
  ]);
  tracker.afterRun([], 'quick_fix', true);
  expect(capture.mock.calls[1]).toEqual([
    'binding_diagnostic_fixed',
    {
      app_id: 'app',
      build_mode: 'visual',
      surface: 'property_field',
      rule_id: 'unknown-component',
      level: 'error',
      fixed_by: 'quick_fix',
      source: 'tooltip',
    },
  ]);
  tracker.afterRun([diagnostic], 'other', true);
  tracker.afterRun([], 'other', true);
  tracker.afterRun([diagnostic], 'other', true);
  tracker.afterRun([], 'edit', false);
  expect(capture).toHaveBeenCalledTimes(2);
});

// Break this catches: an edit after remount goes uncounted when the caret hid the already-seen warning.
test('tracks a fix after remount when the caret initially hides the warning', () => {
  sessionStorage.clear();
  const capture = jest.fn();
  const meta = { appId: 'app', entityId: 'button', fieldKey: 'value', surface: 'property_field' as const };
  const diagnostic: CodeHinterDiagnostic = {
    ruleId: 'unknown-property',
    level: 'warning',
    from: 2,
    to: 8,
    message: 'Unknown property',
    path: 'components.button.text',
  };
  createDiagnosticTracker(meta, capture).afterRun([diagnostic], 'other', true);
  const remounted = createDiagnosticTracker(meta, capture);
  remounted.afterRun([diagnostic], 'other', true, []);
  remounted.afterRun([], 'edit', true);
  expect(capture.mock.calls.map(([event]) => event)).toEqual(['binding_diagnostic_shown', 'binding_diagnostic_fixed']);
});
