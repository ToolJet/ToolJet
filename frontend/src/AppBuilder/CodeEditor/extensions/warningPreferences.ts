import type { CodeHinterDiagnostic } from './types';

export const WARNING_PREFERENCES_KEY = 'codehinterBindingWarningsPreferences';

type IgnoredWarning = {
  ruleId: string;
  path: string;
  entity?: NonNullable<CodeHinterDiagnostic['ignoreEntity']>;
};

type Preferences = {
  warningsOn: boolean;
  ignoredByApp: Record<string, IgnoredWarning[]>;
};

const defaults: Preferences = { warningsOn: true, ignoredByApp: {} };
const noIgnores: IgnoredWarning[] = [];
type StoragePort = Pick<Storage, 'getItem' | 'setItem'>;
type Warning = Pick<CodeHinterDiagnostic, 'level' | 'ruleId' | 'path' | 'ignorePath' | 'ignoreEntity'>;

function isIgnoredWarning(value: unknown): value is IgnoredWarning {
  if (!value || typeof value !== 'object') return false;
  const item = value as IgnoredWarning;
  return (
    typeof item.ruleId === 'string' &&
    typeof item.path === 'string' &&
    (!item.entity || (['components', 'queries'].includes(item.entity.namespace) && typeof item.entity.id === 'string'))
  );
}

function decode(raw: string | null): Preferences {
  if (!raw) return defaults;
  try {
    const value = JSON.parse(raw);
    const entries = Object.entries(value?.ignoredByApp ?? {}).flatMap(([id, records]) =>
      Array.isArray(records) ? [[id, records.filter(isIgnoredWarning)]] : []
    );
    return { warningsOn: value?.warningsOn !== false, ignoredByApp: Object.fromEntries(entries) };
  } catch {
    return defaults;
  }
}

export function ignoredWarningsFor(preferences: Preferences, appId?: string): IgnoredWarning[] {
  return appId && Object.prototype.hasOwnProperty.call(preferences.ignoredByApp, appId)
    ? preferences.ignoredByApp[appId]
    : noIgnores;
}

export function shouldShowDiagnostic(
  preferences: Preferences,
  appId: string | undefined,
  diagnostic: Warning
): boolean {
  if (diagnostic.level === 'error') return true;
  return (
    preferences.warningsOn &&
    !ignoredWarningsFor(preferences, appId).some(
      (item) => item.ruleId === diagnostic.ruleId && item.path === (diagnostic.ignorePath ?? diagnostic.path)
    )
  );
}

export function createWarningPreferences(storage: () => StoragePort | undefined) {
  let snapshot: Preferences | undefined;
  const listeners = new Set<() => void>();

  const getSnapshot = (): Preferences => {
    if (!snapshot) {
      try {
        snapshot = decode(storage()?.getItem(WARNING_PREFERENCES_KEY) ?? null);
      } catch {
        snapshot = defaults;
      }
    }
    return snapshot;
  };

  const publish = (next: Preferences) => {
    snapshot = next;
    for (const listener of listeners) listener();
  };

  const save = (next: Preferences) => {
    try {
      storage()?.setItem(WARNING_PREFERENCES_KEY, JSON.stringify(next));
    } catch {
      // Preferences still work in the current tab when the browser blocks storage.
    }
    publish(next);
  };

  const saveIgnores = (appId: string, records: IgnoredWarning[]) => {
    const current = getSnapshot();
    const ignoredByApp = { ...current.ignoredByApp };
    if (records.length) {
      save({ ...current, ignoredByApp: { ...ignoredByApp, [appId]: records } });
      return;
    }
    delete ignoredByApp[appId];
    save({ ...current, ignoredByApp });
  };

  return {
    getSnapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    sync(raw: string | null) {
      publish(decode(raw));
    },
    setWarningsOn(on: boolean) {
      const current = getSnapshot();
      if (current.warningsOn === on) return false;
      save({ ...current, warningsOn: on });
      return true;
    },
    ignore(appId: string | undefined, diagnostic: Warning) {
      if (!appId || diagnostic.level !== 'warning') return false;
      const path = diagnostic.ignorePath ?? diagnostic.path;
      if (!path) return false;
      const records = ignoredWarningsFor(getSnapshot(), appId);
      if (records.some((item) => item.ruleId === diagnostic.ruleId && item.path === path)) return false;
      saveIgnores(appId, [
        ...records,
        { ruleId: diagnostic.ruleId, path, ...(diagnostic.ignoreEntity ? { entity: diagnostic.ignoreEntity } : {}) },
      ]);
      return true;
    },
    reset(appId?: string) {
      const count = ignoredWarningsFor(getSnapshot(), appId).length;
      if (appId && count) saveIgnores(appId, []);
      return count;
    },
    prune(appId: string, isKnownId: (namespace: 'components' | 'queries', id: string) => boolean, versionId?: string) {
      const records = ignoredWarningsFor(getSnapshot(), appId);
      const live = records.filter(
        ({ entity }) => !entity || entity.versionId !== versionId || isKnownId(entity.namespace, entity.id)
      );
      if (live.length < records.length) saveIgnores(appId, live);
    },
  };
}

export const warningPreferences = createWarningPreferences(() =>
  typeof window === 'undefined' ? undefined : window.localStorage
);

if (typeof window !== 'undefined') {
  window.addEventListener('storage', ({ key, newValue }) => {
    if (key === WARNING_PREFERENCES_KEY || key === null) warningPreferences.sync(newValue);
  });
}
