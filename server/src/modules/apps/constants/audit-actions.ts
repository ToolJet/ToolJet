// Audit actions for apps, merged into AUDIT_CATALOG (audit-logs/events/catalog.ts).
export const APP_AUDIT_ACTIONS = {
  'app.created': { target: 'app' },
  'app.imported': { target: 'app' },
  'app.updated': { target: 'app' },
  'app.deleted': { target: 'app' },
} as const;
