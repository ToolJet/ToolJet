// Audit actions for workspace memberships, merged into AUDIT_CATALOG (audit-logs/events/catalog.ts).
export const WORKSPACE_USER_AUDIT_ACTIONS = {
  'workspace_user.created': { target: 'user' },
  'workspace_user.updated': { target: 'user' },
  'workspace_user.archived': { target: 'user' },
  'workspace_user.unarchived': { target: 'user' },
} as const;
