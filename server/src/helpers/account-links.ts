import { createHash, randomUUID } from 'crypto';

export function positiveMinutes(value: string | undefined, fallback: number): number {
  const minutes = Number(value);
  return /^\d+$/.test(value ?? '') && minutes > 0 && Number.isFinite(new Date(Date.now() + minutes * 60000).getTime())
    ? minutes
    : fallback;
}

export function linkDeadline(purpose: 'reset' | 'invitation'): Date {
  const minutes = positiveMinutes(process.env.LINK_EXPIRY_MINUTES, purpose === 'reset' ? 30 : 24 * 60);
  return new Date(Date.now() + minutes * 60000);
}

// Old links without a deadline must be reissued, never silently extended.
export function linkExpired(deadline?: Date | null): boolean {
  return !(deadline?.getTime() > Date.now());
}

export function newInvitation() {
  return { invitationToken: randomUUID(), invitationTokenExpiry: linkDeadline('invitation') };
}

export function resetTokenDigest(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
