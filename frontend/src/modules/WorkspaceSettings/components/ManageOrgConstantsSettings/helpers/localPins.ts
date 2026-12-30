import type { ConstantType } from '@/_services/types/organizationConstantsV2.types';

// `.env` constants have no database row, so a pin on one cannot be saved on the server. It lives on this device,
// per user and workspace: it survives reloads but does not follow the user to another browser.
export interface PinScope {
  userId: string;
  workspaceId: string;
}

// Matches the server's cap on `local_pins` per request.
export const MAX_DEVICE_PINS = 500;

export type LocalPins = Record<ConstantType, string[]>;

const storageKey = ({ userId, workspaceId }: PinScope) => `tj:constants-pins:${userId}:${workspaceId}`;

// The server gives `.env` rows the id `env:<type>:<name>`; workspace rows have a uuid.
export const isEnvConstantId = (id: string): boolean => id.startsWith('env:');

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];

// Storage can be blocked or hold something else (private mode, hand edits); that reads as no pins.
export function readLocalPins(scope: PinScope): LocalPins {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(scope)) ?? 'null');
    return { Global: strings(saved?.Global), Secret: strings(saved?.Secret) };
  } catch {
    return { Global: [], Secret: [] };
  }
}

// False when storage refuses the write. Callers must surface that: the next list fetch reads the pins back from
// storage, so an unsaved pin is simply gone.
export function writeLocalPins(scope: PinScope, pins: LocalPins): boolean {
  try {
    localStorage.setItem(storageKey(scope), JSON.stringify(pins));
    return true;
  } catch {
    return false;
  }
}

// `env:<type>:<name>` → `<name>`. The server builds these ids, so a saved pin carries its own name.
export const envConstantName = (id: string): string => id.split(':').slice(2).join(':');
