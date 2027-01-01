/** @jest-environment node */
import { createWarningPreferences, ignoredWarningsFor, shouldShowDiagnostic } from '../warningPreferences';

const typo = {
  ruleId: 'unknown-property',
  level: 'warning' as const,
  path: 'components.oldName.val',
  ignorePath: 'components["button-id"].val',
  ignoreEntity: { namespace: 'components' as const, id: 'button-id' },
};

function setup() {
  const records = new Map<string, string>();
  const storage = () => ({
    getItem: (key: string) => records.get(key) ?? null,
    setItem: (key: string, value: string) => {
      records.set(key, value);
    },
  });
  return { preferences: createWarningPreferences(storage), storage };
}

// Break this catches: ignoring a warning uses the display name or leaks to other apps.
test('keeps one ignore for a renamed component across fields and browser reloads', () => {
  const { preferences, storage } = setup();
  expect(preferences.ignore('app-a', typo)).toEqual(true);
  expect(preferences.ignore('app-a', typo)).toEqual(false);
  const reloaded = createWarningPreferences(storage);
  const renamed = { ...typo, path: 'components.newName.val' };
  expect(shouldShowDiagnostic(reloaded.getSnapshot(), 'app-a', renamed)).toEqual(false);
  expect(shouldShowDiagnostic(reloaded.getSnapshot(), 'app-b', renamed)).toEqual(true);
});

// Break this catches: Reset clears other apps, or deleted entities count as ignored warnings.
test('prunes deleted entities and resets only the current app', () => {
  const { preferences } = setup();
  const global = { ruleId: 'unknown-key', level: 'warning' as const, path: 'globals.currentUsr' };
  preferences.ignore('app-a', typo);
  preferences.ignore('app-a', global);
  preferences.ignore('app-b', typo);
  preferences.prune('app-a', () => false);
  expect(ignoredWarningsFor(preferences.getSnapshot(), 'app-a')).toMatchObject([{ path: global.path }]);
  expect(preferences.reset('app-a')).toEqual(1);
  expect(ignoredWarningsFor(preferences.getSnapshot(), 'app-a')).toEqual([]);
  expect(ignoredWarningsFor(preferences.getSnapshot(), 'app-b')).toMatchObject([{ path: typo.ignorePath }]);
});

// Break this catches: disabling warnings breaks Error visibility or fails to notify open editors.
test('switching off is global and leaves Errors visible', () => {
  const { preferences, storage } = setup();
  let changes = 0;
  const stop = preferences.subscribe(() => {
    changes++;
  });
  const error = { ...typo, level: 'error' as const };
  expect(preferences.setWarningsOn(false)).toEqual(true);
  expect(preferences.setWarningsOn(false)).toEqual(false);
  expect(changes).toEqual(1);
  const reloaded = createWarningPreferences(storage).getSnapshot();
  expect(shouldShowDiagnostic(reloaded, 'different-app', typo)).toEqual(false);
  expect(shouldShowDiagnostic(reloaded, 'different-app', error)).toEqual(true);
  expect(preferences.ignore('app-a', error)).toEqual(false);
  stop();
});

// Break this catches: changing versions deletes another version's still-valid ignores.
test('prunes deleted entities only in the version that finished loading', () => {
  const { preferences } = setup();
  const v1 = { ...typo, ignoreEntity: { ...typo.ignoreEntity, versionId: 'v1' } };
  preferences.ignore('app-a', v1);
  preferences.prune('app-a', () => false, 'v2');
  expect(shouldShowDiagnostic(preferences.getSnapshot(), 'app-a', typo)).toEqual(false);
  preferences.prune('app-a', () => false, 'v1');
  expect(shouldShowDiagnostic(preferences.getSnapshot(), 'app-a', typo)).toEqual(true);
});
