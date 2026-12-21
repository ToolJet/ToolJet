import { WORKSPACE_AUDIT_ACTIONS } from '@modules/organizations/constants/audit-actions';
import { USER_AUDIT_ACTIONS } from '@modules/users/constants/audit-actions';
import { WORKSPACE_USER_AUDIT_ACTIONS } from '@modules/organization-users/constants/audit-actions';
import { APP_AUDIT_ACTIONS } from '@modules/apps/constants/audit-actions';
import { MODULE_AUDIT_ACTIONS } from '@modules/modules/constants/audit-actions';
import { WORKFLOW_AUDIT_ACTIONS } from '@modules/workflows/constants/audit-actions';
import { FOLDER_AUDIT_ACTIONS } from '@modules/folders/constants/audit-actions';
import { VERSION_AUDIT_ACTIONS } from '@modules/versions/constants/audit-actions';
import { GROUP_AUDIT_ACTIONS } from '@modules/group-permissions/constants/audit-actions';
import { CONSTANT_AUDIT_ACTIONS } from '@modules/organization-constants/constants/audit-actions';

// Every audit action, keyed by its spec name (`<resource>.<verb>`). Each module owns its actions in
// `constants/audit-actions.ts`; this file only merges them. A route spec may only name an action listed here.
export const AUDIT_CATALOG = {
  ...WORKSPACE_AUDIT_ACTIONS,
  ...USER_AUDIT_ACTIONS,
  ...WORKSPACE_USER_AUDIT_ACTIONS,
  ...APP_AUDIT_ACTIONS,
  ...MODULE_AUDIT_ACTIONS,
  ...WORKFLOW_AUDIT_ACTIONS,
  ...FOLDER_AUDIT_ACTIONS,
  ...VERSION_AUDIT_ACTIONS,
  ...GROUP_AUDIT_ACTIONS,
  ...CONSTANT_AUDIT_ACTIONS,
} as const satisfies Record<string, { target: string }>;

export type AuditAction = keyof typeof AUDIT_CATALOG;
export type AuditTargetType = (typeof AUDIT_CATALOG)[AuditAction]['target'];
