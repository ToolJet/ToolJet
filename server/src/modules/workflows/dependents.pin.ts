import { pinIsDraftSentinel } from '@modules/versions/workflow-ref.util';

export type WorkflowPinKind = 'version' | 'draft' | 'released-floating';

export interface ResolvedWorkflowPin {
  kind: WorkflowPinKind;
  // The version name; for a floating pin the released version's name, null while nothing is released.
  name: string | null;
}

// A default-branch saved version a named pin can match (see `findWorkflowVersionsForPins`).
export interface WorkflowVersionRow {
  id: string;
  name: string;
  status: string;
}

// An empty pin and the two sentinels do not name a version: they follow the released one.
export function isFloatingPin(pin: string): boolean {
  return !pin || pinIsDraftSentinel(pin);
}

// Resolves each distinct stored pin the way a query run does (`resolveWorkflowRef`): a name matches a default-branch
// version, published before draft. A name that matches nothing is still a use of that name.
export function resolveWorkflowPins(
  pins: string[],
  versions: WorkflowVersionRow[],
  releasedName: string | null
): Map<string, ResolvedWorkflowPin> {
  const byPin = new Map<string, ResolvedWorkflowPin>();
  for (const pin of pins) {
    if (isFloatingPin(pin)) {
      byPin.set(pin, { kind: 'released-floating', name: releasedName });
      continue;
    }
    const named = versions.filter((v) => v.name === pin);
    const kind = named.some((v) => v.status === 'PUBLISHED') || !named.length ? 'version' : 'draft';
    byPin.set(pin, { kind, name: pin });
  }
  return byPin;
}
