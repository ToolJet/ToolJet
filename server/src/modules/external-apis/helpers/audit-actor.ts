import { isEmail, isUUID } from 'class-validator';

export const ON_BEHALF_OF_HEADER = 'tj-on-behalf-of';
const USER_LOOKUP_MAX_LENGTH = 320;

export interface ExternalApiActor {
  authMethod: 'shared_secret';
  onBehalfOf?: { id: string; email: string };
}

export interface RequestWithExternalApiActor {
  tj_external_api_actor?: ExternalApiActor;
}

export type UserLookup = { id: string } | { email: string };

interface AuditEntry {
  userId?: string;
  metadata?: object;
}

/** A user id or email, or null for a value that can never name a user. */
export function parseUserIdOrEmail(raw: unknown): UserLookup | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value || value.length > USER_LOOKUP_MAX_LENGTH) return null;
  if (isUUID(value)) return { id: value };
  if (isEmail(value)) return { email: value.toLowerCase() };
  return null;
}

/**
 * The on-behalf-of user is asserted by the shared-secret holder, so it only changes who an audit row is
 * attributed to; the workspace admin the service acted as is kept as `fallbackActorId`.
 */
export function applyExternalApiActor<T extends AuditEntry>(entry: T, actor?: ExternalApiActor): T {
  if (!actor) return entry;
  const { authMethod, onBehalfOf } = actor;
  return {
    ...entry,
    userId: onBehalfOf?.id ?? entry.userId,
    metadata: {
      ...entry.metadata,
      externalApi: onBehalfOf
        ? { authMethod, onBehalfOf, asserted: true, fallbackActorId: entry.userId }
        : { authMethod },
    },
  };
}
