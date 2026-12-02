import type { ConstantType } from '@/_services/types/organizationConstantsV2.types';

// `.env` constants have no database row, so a pin on one cannot be saved on the server. It lives on this device,
// per user and workspace: it survives reloads but does not follow the user to another browser.
export interface PinScope {
  userId: string;
  workspaceId: string;
}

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

export function writeLocalPins(scope: PinScope, pins: LocalPins): void {
  try {
    localStorage.setItem(storageKey(scope), JSON.stringify(pins));
  } catch {
    // The pin then lasts until the page is reloaded; the list still shows it from the server response.
  }
}
