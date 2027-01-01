import posthogHelper from '@/modules/common/helpers/posthogHelper';
import type { FieldContext } from './fieldContext';
import type { CodeHinterDiagnostic } from './types';

type Meta = Pick<FieldContext, 'appId' | 'entityId' | 'fieldKey' | 'buildMode' | 'surface'>;
export type DiagnosticCause = 'edit' | 'quick_fix' | 'popup_fix' | 'other';
type Capture = (event: string, properties: Record<string, string | number | boolean | undefined>) => void;
const prefix = 'tooljet.codeHinter.shown.';
const captureEvent: Capture = (event, properties) => posthogHelper?.captureEvent?.(event, properties);

export function diagnosticKey(
  appId: string,
  context: Pick<Meta, 'entityId' | 'fieldKey'>,
  diagnostic: CodeHinterDiagnostic
): string {
  const raw = JSON.stringify([appId, context.entityId, context.fieldKey, diagnostic.ruleId, diagnostic.path]);
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) hash = Math.imul(hash ^ raw.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(36);
}

function diagnosticProperties(meta: Meta, diagnostic: CodeHinterDiagnostic) {
  return {
    app_id: meta.appId,
    build_mode: meta.buildMode,
    surface: meta.surface,
    rule_id: diagnostic.ruleId,
    level: diagnostic.level,
  };
}

export function trackWarningIgnored(meta: Meta, diagnostic: CodeHinterDiagnostic) {
  captureEvent('binding_diagnostic_ignored', diagnosticProperties(meta, diagnostic));
}

export function trackWarningsSwitched(meta: Partial<Meta>, isOn: boolean) {
  captureEvent('binding_warnings_switched', { app_id: meta.appId, build_mode: meta.buildMode, is_on: isOn });
}

export function trackIgnoresReset(meta: Partial<Meta>, count: number) {
  captureEvent('binding_ignores_reset', { app_id: meta.appId, build_mode: meta.buildMode, ignored_count: count });
}

export function createDiagnosticTracker(meta: Meta, capture: Capture = captureEvent) {
  let previous = new Map<string, CodeHinterDiagnostic>();
  const shown = new Set<string>();
  const properties = (diagnostic: CodeHinterDiagnostic) => diagnosticProperties(meta, diagnostic);
  const wasShown = (key: string) => {
    if (shown.has(key)) return true;
    try {
      return Boolean(sessionStorage.getItem(prefix + key));
    } catch {
      return false;
    }
  };

  return {
    afterRun(
      diagnostics: CodeHinterDiagnostic[],
      cause: DiagnosticCause,
      hasBinding: boolean,
      visible: CodeHinterDiagnostic[] = diagnostics,
      bindingRemains: (diagnostic: CodeHinterDiagnostic) => boolean = () => true
    ) {
      if (!meta.appId || !meta.entityId || !meta.fieldKey) return;
      const keyFor = (diagnostic: CodeHinterDiagnostic) => diagnosticKey(meta.appId ?? '', meta, diagnostic);
      const current = new Map(diagnostics.map((diagnostic) => [keyFor(diagnostic), diagnostic]));
      const visibleKeys = new Set(visible.map(keyFor));
      for (const key of visibleKeys) {
        if (wasShown(key)) continue;
        shown.add(key);
        try {
          sessionStorage.setItem(prefix + key, '1');
        } catch {
          // The editor still works when browser storage is unavailable.
        }
        const diagnostic = current.get(key);
        if (diagnostic) capture('binding_diagnostic_shown', properties(diagnostic));
      }
      if (cause !== 'other' && hasBinding) {
        for (const [key, diagnostic] of previous) {
          if (!current.has(key) && bindingRemains(diagnostic))
            capture('binding_diagnostic_fixed', {
              ...properties(diagnostic),
              fixed_by: cause === 'edit' ? 'edit' : 'quick_fix',
              ...(cause !== 'edit' ? { source: cause === 'popup_fix' ? 'popup' : 'tooltip' } : {}),
            });
        }
      }
      previous = new Map(Array.from(current).filter(([key]) => previous.has(key) || wasShown(key)));
    },
  };
}
