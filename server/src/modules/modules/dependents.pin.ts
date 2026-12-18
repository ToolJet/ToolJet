import { DRAFT_SENTINEL } from '@modules/versions/ref-sentinels';
import type { ModuleVersionRow } from './dependents.repository';

export type PinKind = 'version' | 'draft' | 'unpinned';

export interface ClassifiedPin {
  kind: PinKind;
  // The version name, or the reference / legacy version id when `isUuid`; null for a draft or unpinned embed.
  ref: string | null;
  isUuid: boolean;
}

export interface ResolvedPin {
  kind: PinKind;
  name: string | null;
  referenceId: string | null;
  // Identity of the version the pin names, so a name, a reference id and a legacy id of one version merge.
  key: string;
  released: boolean;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Classifies a stored ModuleViewer pin (see `findModuleUses`); the stored string is never resolved at runtime here.
export function classifyPin(pin: string): ClassifiedPin {
  if (!pin) return { kind: 'unpinned', ref: null, isUuid: false };
  if (pin === DRAFT_SENTINEL) return { kind: 'draft', ref: null, isUuid: false };
  return { kind: 'version', ref: pin, isUuid: UUID_RE.test(pin) };
}

// The version references among stored pins, for one batched `findModuleVersionsForPins` lookup.
export function versionRefs(pins: string[]): string[] {
  return pins
    .map((pin) => classifyPin(pin))
    .filter((c) => c.kind === 'version')
    .map((c) => c.ref);
}

// Resolves each distinct pin against the module's saved versions. Runtime serves a pin from the default branch first,
// and only a version it can serve: published, or a draft not yet synced to git (module-ref.util.ts). Such a version
// wins here too, so a same-named version on another branch is not taken for the used one. Otherwise: a version of
// `branchId`, then the default branch, then any, so a version copied to a branch keeps its name; that stays the
// conservative pick when runtime would not serve the default-branch version.
export function resolvePins(
  pins: string[],
  versions: ModuleVersionRow[],
  currentVersionId: string | null,
  branchId: string,
  defaultBranchId: string
): Map<string, ResolvedPin> {
  const onDefault = (v: ModuleVersionRow) => v.branch_id === defaultBranchId || v.branch_id === null;
  const served = (v: ModuleVersionRow) =>
    onDefault(v) && v.version_type === 'version' && (v.status === 'PUBLISHED' || !v.is_synced);
  const rank = (v: ModuleVersionRow) =>
    (served(v) ? 0 : 10) +
    (v.branch_id === branchId ? 0 : onDefault(v) ? 1 : 2) * 2 +
    (v.version_type === 'version' ? 0 : 1);
  const best = (matches: ModuleVersionRow[]) =>
    [...matches].sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id))[0];
  const byPin = new Map<string, ResolvedPin>();
  for (const pin of pins) {
    const { kind, ref, isUuid } = classifyPin(pin);
    if (kind !== 'version') {
      byPin.set(pin, { kind, name: null, referenceId: null, key: kind, released: false });
      continue;
    }
    const match = best(
      versions.filter((v) => (isUuid ? v.module_reference_id === ref || v.id === ref : v.name === ref))
    );
    byPin.set(pin, {
      kind,
      name: match?.name ?? (isUuid ? null : ref),
      referenceId: match?.module_reference_id ?? null,
      key: match ? `version:${match.id}` : `pin:${pin}`,
      released: !!match && match.id === currentVersionId,
    });
  }
  return byPin;
}
