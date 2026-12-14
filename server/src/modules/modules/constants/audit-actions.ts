// Audit actions for modules, merged into AUDIT_CATALOG (audit-logs/events/catalog.ts).
export const MODULE_AUDIT_ACTIONS = {
  'module.created': { target: 'module' },
  'module.imported': { target: 'module' },
  'module.updated': { target: 'module' },
  'module.deleted': { target: 'module' },
} as const;
