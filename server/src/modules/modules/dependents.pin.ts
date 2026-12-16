export type PinKind = 'version' | 'draft' | 'unpinned';

export interface ClassifiedPin {
  kind: PinKind;
  ref: string | null;
  isUuid: boolean;
}

export function classifyPin(_pin: string): ClassifiedPin {
  return { kind: 'unpinned', ref: null, isUuid: false };
}
