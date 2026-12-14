// Audit actions for instance users, merged into AUDIT_CATALOG (audit-logs/events/catalog.ts).
export const USER_AUDIT_ACTIONS = {
  'user.updated': { target: 'user' },
  'user.archived': { target: 'user' },
  'user.unarchived': { target: 'user' },
} as const;
