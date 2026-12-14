// Audit actions for workflows, merged into AUDIT_CATALOG (audit-logs/events/catalog.ts).
export const WORKFLOW_AUDIT_ACTIONS = {
  'workflow.created': { target: 'workflow' },
  'workflow.imported': { target: 'workflow' },
  'workflow.updated': { target: 'workflow' },
  'workflow.deleted': { target: 'workflow' },
} as const;
