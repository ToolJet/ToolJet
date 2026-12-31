import { createHash, timingSafeEqual } from 'crypto';

// Hash both first: equal-length digests, so timing leaks neither content nor length.
export function secretsMatch(given: string | undefined | null, expected: string | undefined | null): boolean {
  if (typeof expected !== 'string' || expected.length === 0 || typeof given !== 'string') return false;
  const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest();
  return timingSafeEqual(digest(given), digest(expected));
}
