// Audit actions for workspace groups, merged into AUDIT_CATALOG (audit-logs/events/catalog.ts).
export const GROUP_AUDIT_ACTIONS = {
  'group.created': { target: 'group' },
  'group.updated': { target: 'group' },
  'group.deleted': { target: 'group' },
  'group.member_added': { target: 'group' },
  'group.member_removed': { target: 'group' },
} as const;
