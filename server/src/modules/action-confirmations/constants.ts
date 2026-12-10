import { MODULES } from '@modules/app/constants/modules';
import { FEATURE_KEY as ORGANIZATION_FEATURE } from '@modules/organizations/constants';
import { FEATURE_KEY as CONSTANT_FEATURE, OrganizationConstantType } from '@modules/organization-constants/constants';
import { FEATURE_KEY as LICENSE_FEATURE } from '@modules/licensing/constants';
import { FEATURE_KEY as PAT_FEATURE } from '@modules/personal-access-tokens/constants';
import { FEATURE_KEY as PROFILE_FEATURE } from '@modules/profile/constants';
import { FEATURE_KEY as DATA_SOURCE_FEATURE } from '@modules/data-sources/constants';
import { FEATURE_KEY as CODE_PAGE_SECURITY_FEATURE } from '@modules/code-page-security/constants';
import { FEATURE_KEY as APP_SECURITY_FEATURE } from '@modules/app-security/constants';

/** The request header that carries an approved confirmation when the browser sends the action again. */
export const CONFIRMATION_HEADER = 'tj-action-confirmation';

/** How long a confirmation may wait for approval and then for the action to be sent again. */
export const CONFIRMATION_TTL_MINUTES = 5;

/**
 * The confirmed window: after a confirmed action, the ToolJet page that asked may skip the password while it keeps working. The
 * grant is a secret the server gives that page once; the frontend keeps it only in memory, and only on settings
 * pages, where no app code runs.
 */
export const GRANT_HEADER = 'tj-action-confirmation-grant';
/** Sent with the confirmed request to ask for a grant. */
export const WANT_GRANT_HEADER = 'tj-action-confirmation-want-grant';
/** Each action through the window keeps it open this much longer... */
export const GRANT_TTL_MINUTES = 15;
/** ...but no longer than this after the password was given. */
export const GRANT_MAX_MINUTES = 120;

/** Wrong passwords a confirmation accepts before it can no longer be approved. */
export const MAX_FAILED_ATTEMPTS = 5;

export type ConfirmedRequest = { method: string; query?: Record<string, unknown> };

/**
 * Which actions a browser login must confirm with the password in ToolJet's confirm window: a feature key, or every
 * request to the module that isn't a GET ('all-writes'). A function decides per request.
 *
 * Only browser logins are asked (see `needsConfirmation` in interceptor.ts). Tokens (CLI, API, MCP) are not.
 */
export const CONFIRMED_ACTIONS: Partial<
  Record<MODULES, 'all-writes' | Record<string, true | ((req: ConfirmedRequest) => boolean)>>
> = {
  // Who can do what
  [MODULES.ORGANIZATION_USER]: 'all-writes',
  [MODULES.GROUP_PERMISSIONS]: 'all-writes',
  [MODULES.USER]: 'all-writes',
  [MODULES.ORGANIZATIONS]: { [ORGANIZATION_FEATURE.WORKSPACE_ARCHIVE]: true },

  // How people log in
  [MODULES.LOGIN_CONFIGS]: 'all-writes',
  [MODULES.SMTP]: 'all-writes',
  [MODULES.CUSTOM_DOMAINS]: 'all-writes',
  [MODULES.INSTANCE_SETTINGS]: 'all-writes',
  [MODULES.SSRF]: 'all-writes',
  [MODULES.LICENSING]: {
    [LICENSE_FEATURE.UPDATE_LICENSE]: true,
    [LICENSE_FEATURE.UPDATE_ENV_LICENSE_SETTING]: true,
  },
  [MODULES.CODE_PAGE_SECURITY]: { [CODE_PAGE_SECURITY_FEATURE.UPDATE_CODE_PAGE_SECURITY]: true },
  [MODULES.APP_SECURITY_POLICY]: 'all-writes',
  [MODULES.APP_SECURITY]: { [APP_SECURITY_FEATURE.OVERRIDE_GATE]: true },

  // Credentials
  [MODULES.PERSONAL_ACCESS_TOKENS]: {
    [PAT_FEATURE.CREATE_PAT]: true,
    [PAT_FEATURE.APPROVE_DEVICE_LOGIN]: true,
  },
  [MODULES.PROFILE]: { [PROFILE_FEATURE.MFA_DISABLE]: true },
  [MODULES.GLOBAL_DATA_SOURCE]: {
    [DATA_SOURCE_FEATURE.CREATE]: true,
    [DATA_SOURCE_FEATURE.UPDATE]: true,
    [DATA_SOURCE_FEATURE.DELETE]: true,
    [DATA_SOURCE_FEATURE.SCOPE_CHANGE]: true,
    [DATA_SOURCE_FEATURE.AUTHORIZE]: true,
  },
  [MODULES.GIT_SYNC_CONFIGS]: 'all-writes',
  [MODULES.ORGANIZATION_CONSTANT]: {
    [CONSTANT_FEATURE.CREATE]: true,
    [CONSTANT_FEATURE.UPDATE]: true,
    [CONSTANT_FEATURE.DELETE]: true,
    // Reading values in plain text. Global constants aren't secret; secret and server constants are.
    [CONSTANT_FEATURE.GET_DECRYPTED_CONSTANTS]: (req) => req.query?.type !== OrganizationConstantType.GLOBAL,
  },
};

export function isConfirmedAction(module: MODULES | undefined, feature: string | undefined, req: ConfirmedRequest) {
  const rule = module && CONFIRMED_ACTIONS[module];
  if (!rule) return false;
  if (rule === 'all-writes') return req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS';
  const check = feature ? rule[feature] : undefined;
  if (!check) return false;
  return check === true || check(req);
}

/** What the confirm window calls the action. Anything not named here is described by its module. */
const ACTION_NAMES: Record<string, string> = {
  [`${MODULES.ORGANIZATION_USER}:user_invite`]: 'Invite a user to the workspace',
  [`${MODULES.ORGANIZATION_USER}:user_bulk_upload`]: 'Add or update users from a CSV file',
  [`${MODULES.ORGANIZATION_USER}:user_archive`]: 'Archive a user',
  [`${MODULES.ORGANIZATION_USER}:user_archive_all`]: 'Archive a user in every workspace',
  [`${MODULES.ORGANIZATION_USER}:user_unarchive`]: 'Unarchive a user',
  [`${MODULES.ORGANIZATION_USER}:user_unarchive_all`]: 'Unarchive a user in every workspace',
  [`${MODULES.ORGANIZATION_USER}:user_update`]: "Change a user's details, role or groups",
  [`${MODULES.GROUP_PERMISSIONS}:change_user_role`]: "Change a user's role",
  [`${MODULES.GROUP_PERMISSIONS}:assign_group_admin`]: 'Make a user a group admin',
  [`${MODULES.GROUP_PERMISSIONS}:revoke_group_admin`]: 'Remove a group admin',
  [`${MODULES.GROUP_PERMISSIONS}:add_group_user`]: 'Add users to a group',
  [`${MODULES.GROUP_PERMISSIONS}:delete_group_user`]: 'Remove a user from a group',
  [`${MODULES.USER}:CHANGE_USER_PASSWORD`]: "Change another user's password",
  [`${MODULES.USER}:AUTO_UPDATE_USER_PASSWORD`]: "Reset another user's password",
  [`${MODULES.USER}:TOGGLE_USER_MFA`]: "Change another user's two-factor setting",
  [`${MODULES.USER}:UPDATE_USER_TYPE`]: 'Make a user a super admin, or remove it',
  [`${MODULES.USER}:UPDATE_USER_TYPE_INSTANCE`]: 'Make a user a super admin, or remove it',
  [`${MODULES.ORGANIZATIONS}:workspace_archive`]: 'Archive a workspace',
  [`${MODULES.LICENSING}:update_license`]: 'Change the licence key',
  [`${MODULES.LICENSING}:update_env_license_setting`]: 'Change where the licence key comes from',
  [`${MODULES.PERSONAL_ACCESS_TOKENS}:CREATE_PAT`]: 'Create a personal access token',
  [`${MODULES.PERSONAL_ACCESS_TOKENS}:APPROVE_DEVICE_LOGIN`]: 'Sign in the ToolJet CLI on a device',
  [`${MODULES.PROFILE}:mfa_disable`]: 'Turn off your two-factor authentication',
  [`${MODULES.GLOBAL_DATA_SOURCE}:CREATE`]: 'Create a data source',
  [`${MODULES.GLOBAL_DATA_SOURCE}:UPDATE`]: "Change a data source's settings or credentials",
  [`${MODULES.GLOBAL_DATA_SOURCE}:DELETE`]: 'Delete a data source',
  [`${MODULES.GLOBAL_DATA_SOURCE}:SCOPE_CHANGE`]: 'Change who can use a data source',
  [`${MODULES.GLOBAL_DATA_SOURCE}:AUTHORIZE`]: 'Connect a data source to an account (OAuth)',
  [`${MODULES.ORGANIZATION_CONSTANT}:create`]: 'Create a workspace constant or secret',
  [`${MODULES.ORGANIZATION_CONSTANT}:update`]: 'Change a workspace constant or secret',
  [`${MODULES.ORGANIZATION_CONSTANT}:delete`]: 'Delete a workspace constant or secret',
  [`${MODULES.ORGANIZATION_CONSTANT}:get_decrypted`]: 'Show the values of workspace secrets',
  [`${MODULES.CODE_PAGE_SECURITY}:UPDATE_CODE_PAGE_SECURITY`]: 'Change what code pages may reach',
  [`${MODULES.APP_SECURITY}:OVERRIDE_GATE`]: 'Release an app past a failed security scan',
};

const MODULE_NAMES: Partial<Record<MODULES, string>> = {
  [MODULES.ORGANIZATION_USER]: 'Change workspace users',
  [MODULES.GROUP_PERMISSIONS]: 'Change groups and their permissions',
  [MODULES.USER]: 'Change a user account',
  [MODULES.LOGIN_CONFIGS]: 'Change how people sign in (SSO and login settings)',
  [MODULES.SMTP]: 'Change the email (SMTP) settings',
  [MODULES.CUSTOM_DOMAINS]: 'Change the custom domain',
  [MODULES.INSTANCE_SETTINGS]: 'Change instance settings',
  [MODULES.SSRF]: 'Change which addresses data sources may reach',
  [MODULES.APP_SECURITY_POLICY]: 'Change the app security scan policy',
  [MODULES.GIT_SYNC_CONFIGS]: 'Change the Git sync settings',
};

export function actionName(module: MODULES | undefined, feature: string | undefined): string {
  return ACTION_NAMES[`${module}:${feature}`] ?? (module && MODULE_NAMES[module]) ?? 'Change an admin setting';
}
