import { DRAFT_SENTINEL } from '@modules/versions/ref-sentinels';

export type PinKind = 'version' | 'draft' | 'unpinned';

export interface ClassifiedPin {
  kind: PinKind;
  // The version name, or the reference / legacy version id when `isUuid`; null for a draft or unpinned embed.
  ref: string | null;
  isUuid: boolean;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Classifies a stored ModuleViewer pin (see `findModuleUses`); the stored string is never resolved at runtime here.
export function classifyPin(pin: string): ClassifiedPin {
  if (!pin) return { kind: 'unpinned', ref: null, isUuid: false };
  if (pin === DRAFT_SENTINEL) return { kind: 'draft', ref: null, isUuid: false };
  return { kind: 'version', ref: pin, isUuid: UUID_RE.test(pin) };
}
