// Audit actions for app, module and workflow folders, merged into AUDIT_CATALOG (audit-logs/events/catalog.ts).
export const FOLDER_AUDIT_ACTIONS = {
  'app_folder.created': { target: 'app_folder' },
  'app_folder.updated': { target: 'app_folder' },
  'app_folder.deleted': { target: 'app_folder' },
  'module_folder.created': { target: 'module_folder' },
  'module_folder.updated': { target: 'module_folder' },
  'module_folder.deleted': { target: 'module_folder' },
  'workflow_folder.created': { target: 'workflow_folder' },
  'workflow_folder.updated': { target: 'workflow_folder' },
  'workflow_folder.deleted': { target: 'workflow_folder' },
} as const;
