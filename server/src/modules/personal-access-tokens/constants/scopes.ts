import { FEATURE_KEY as BRANCH_FEATURE } from '@modules/workspace-branches/constants';
import { FEATURE_KEY as GROUP_FEATURE } from '@modules/group-permissions/constants';
import { MODULES } from '@modules/app/constants/modules';
import { FEATURE_KEY as ORGANIZATION_USER_FEATURE } from '@modules/organization-users/constants';
import { FEATURE_KEY as AUTH_FEATURE } from '@modules/auth/constants';
import { FEATURE_KEY as ORGANIZATION_CONSTANT_FEATURE } from '@modules/organization-constants/constants';
import { FEATURE_KEY as VERSION_FEATURE } from '@modules/versions/constants';
import { FEATURE_KEY as CODE_MODE_SOURCE_FEATURE } from '@modules/code-mode-source/constants';
import { FEATURE_KEY as PLUGIN_FEATURE } from '@modules/plugins/constants';
import { FEATURE_KEY as LIBRARY_FEATURE } from '@modules/custom-component-libraries/constants';
import { FEATURE_KEY as APP_FEATURE } from '@modules/apps/constants';
import { FEATURE_KEY as DATA_QUERY_FOLDER_FEATURE } from '@modules/data-query-folders/constants';
import { FEATURE_KEY as APP_SECURITY_FEATURE } from '@modules/app-security/constants';

/**
 * What a WORKSPACE personal access token may reach.
 *
 * Deliberately a code-level constant rather than per-token data: every workspace PAT gets the same
 * ceiling, so there is nothing to configure, nothing to migrate, and no way to mint an
 * accidentally-unrestricted token. Widening access means adding a bundle to PAT_ALLOWED_BUNDLES —
 * a visible, reviewable change.
 *
 * Grouped into bundles rather than listing raw module names so that widening is a decision about
 * capability ("should tokens be able to administer the workspace?") instead of a judgement about
 * internal identifiers nobody can weigh in review.
 *
 * Applies to workspace tokens without an appId only; the other session kinds are described in this
 * module's AGENTS.md.
 */
export enum PAT_BUNDLE {
  APPS = 'apps',
  DATA = 'data',
  WORKFLOWS = 'workflows',
  WORKSPACE_USERS = 'workspace_users',
  WORKSPACE_ADMIN = 'workspace_admin',
  INSTANCE_ADMIN = 'instance_admin',
}

export const PAT_BUNDLE_MODULES: Record<PAT_BUNDLE, MODULES[]> = {
  [PAT_BUNDLE.APPS]: [
    MODULES.APP,
    MODULES.VERSION,
    MODULES.APP_HISTORY,
    MODULES.APP_PERMISSIONS,
    MODULES.APP_GIT,
    MODULES.FOLDER,
    MODULES.FOLDER_APPS,
    MODULES.MODULE_FOLDER,
    MODULES.MODULES,
    MODULES.IMPORT_EXPORT_RESOURCES,
    MODULES.TEMPLATES,
    MODULES.COMMENT,
    MODULES.THREAD,
    MODULES.FILE,
    MODULES.ORGANIZATION_THEMES,
    // Scan an app version and upload SARIF from CI; per-app edit permission still applies. Releasing past a failed
    // gate is not reachable (PAT_DENIED_FEATURES).
    MODULES.APP_SECURITY,
    // An app's stored source: read and written with the app's own permissions. Import, publish and dev uploads act
    // only on a library no other app uses (checked in the service, for every caller).
    MODULES.CODE_MODE_SOURCE,
    MODULES.WORKSPACE_BRANCHES,
  ],
  [PAT_BUNDLE.DATA]: [
    MODULES.DATA_QUERY,
    MODULES.DATA_QUERY_FOLDERS,
    MODULES.GLOBAL_DATA_SOURCE,
    MODULES.FOLDER_DATA_SOURCES,
    MODULES.DATA_SOURCE_FOLDER,
    MODULES.TOOLJET_DATABASE,
    MODULES.APP_ENVIRONMENTS,
  ],
  [PAT_BUNDLE.WORKFLOWS]: [MODULES.WORKFLOWS, MODULES.WORKFLOW_FOLDER],
  [PAT_BUNDLE.WORKSPACE_USERS]: [MODULES.ORGANIZATION_USER, MODULES.GROUP_PERMISSIONS],
  [PAT_BUNDLE.WORKSPACE_ADMIN]: [
    MODULES.ORGANIZATIONS,
    MODULES.USER,
    MODULES.ORGANIZATION_CONSTANT,
    MODULES.ORGANIZATION_VARIABLE,
    MODULES.ORGANIZATION_PAYMENTS,
    MODULES.CUSTOM_STYLES,
    MODULES.CUSTOM_DOMAINS,
    MODULES.WHITE_LABELLING,
    MODULES.LOGIN_CONFIGS,
    MODULES.GIT_SYNC,
    MODULES.GIT_SYNC_CONFIGS,
    MODULES.SMTP,
    MODULES.CONFIGS,
  ],
  [PAT_BUNDLE.INSTANCE_ADMIN]: [
    MODULES.INSTANCE_SETTINGS,
    MODULES.LICENSING,
    MODULES.SCIM,
    MODULES.AUDIT_LOGS,
    MODULES.METRICS,
    MODULES.PLUGINS,
    MODULES.CRM,
  ],
};

/**
 * Modules that must never appear in a bundle, whatever gets allowed later. Reaching
 * PERSONAL_ACCESS_TOKENS would let a token mint further tokens — a persistence mechanism that
 * survives revoking the original and launders a scoped token into an unscoped one. AUTH, SESSION
 * and PROFILE are the credential surface itself.
 *
 * Enforced by test, not by convention.
 */
export const PAT_NEVER_GRANTABLE: MODULES[] = [
  MODULES.PERSONAL_ACCESS_TOKENS,
  MODULES.AUTH,
  MODULES.SESSION,
  MODULES.PROFILE,
];

/**
 * Modules deliberately left out of every bundle, with the reason. Adding a module to MODULES
 * without placing it here or in a bundle fails the exhaustiveness test — so a new area of the API
 * forces a conscious decision instead of silently becoming a 403 nobody understands.
 */
export const PAT_UNASSIGNED_MODULES: MODULES[] = [
  ...PAT_NEVER_GRANTABLE, // credential surface — see above
  MODULES.AI, // builds apps, but its endpoints spend money on model calls
  MODULES.EXTERNAL_APIS, // authenticated by a separate instance-wide secret, not by a session
  MODULES.ONBOARDING, // signup/invite flow, meaningless for a machine client
  MODULES.METADATA, // instance metadata
  MODULES.FRONTEND_METRICS, // browser telemetry ingestion, not required by automation clients
  MODULES.CUSTOM_COMPONENT_LIBRARIES, // uploads code that runs inside apps; not granted pending a decision
  MODULES.QUERY_LIBRARY, // workspace-wide query management remains denied pending an explicit token-access decision
  MODULES.ROOT, // health and version
  // Widens what pages may reach (their Content Security Policy); an admin's decision in the browser only.
  MODULES.CODE_PAGE_SECURITY,
  // Scan policy and exceptions decide what may ship; an admin's decision in the browser only.
  MODULES.APP_SECURITY_POLICY,
  MODULES.SSRF, // outbound request settings: super admin in the UI only, never a token
  MODULES.WORKSPACE_CONTEXT, // whole-workspace inventory; no token client uses it
  MODULES.APP_USAGE_ANALYTICS, // admin dashboard reads; not granted to tokens pending a decision
  // Holds bucket keys and can make files public; not granted to tokens pending a decision. App queries on the
  // ToolJet Storage data source run through DATA_QUERIES and are not affected.
  MODULES.STORAGE,
  // Uploads and publishes JS bundles that execute inside every app that uses them.
  MODULES.CUSTOM_COMPONENT_LIBRARIES,
];

/**
 * The live allowlist. Everything not reachable from these bundles is denied.
 *
 * Supports app-building and workflow automation clients. MODULES.AI is
 * deliberately unassigned pending a decision — it builds apps, but its endpoints spend money on
 * model calls, so a workspace automation token should not reach it by default.
 */
export const PAT_ALLOWED_BUNDLES: PAT_BUNDLE[] = [
  PAT_BUNDLE.APPS,
  PAT_BUNDLE.DATA,
  PAT_BUNDLE.WORKFLOWS,
  PAT_BUNDLE.WORKSPACE_USERS,
];

/**
 * What an APP-PINNED session minted from a WORKSPACE token may reach — the browser-render check,
 * which boots the real player against one app and lints the DOM.
 *
 * MEASURED from a real editor boot with PAT_SCOPE_AUDIT=true, not guessed. Re-measure rather than
 * extend by reasoning.
 *
 * The EDITOR, not the viewer: an AI-built app has not been released, so /applications/<id> renders
 * "App URL Unavailable" without reaching the app at all.
 */
export const PAT_APP_VIEWER_MODULES: MODULES[] = [
  MODULES.AUTH,
  MODULES.APP,
  MODULES.APP_ENVIRONMENTS,
  MODULES.ORGANIZATION_CONSTANT,
  MODULES.DATA_QUERY,
  MODULES.GLOBAL_DATA_SOURCE,
  MODULES.CUSTOM_STYLES,

  // ?version= boots hit GET versions/:id; not on every boot
  MODULES.VERSION,

  // Not observed: the measured app has no custom theme and no file component. An app that has them
  // would 403 mid-render.
  MODULES.ORGANIZATION_THEMES,
  MODULES.FILE,

  // The editor's query list renders nothing until the folder fetch resolves — a denial leaves the
  // panel empty even though the queries loaded. Read only; see PAT_APP_VIEWER_FEATURES.
  MODULES.DATA_QUERY_FOLDERS,
];

/**
 * Feature-level narrowing WITHIN PAT_APP_VIEWER_MODULES. A module listed here is reachable only
 * through these features; a module absent from this map is reachable in full.
 *
 * Module granularity is not safe for every module on the list: the app pin only fires on routes
 * that carry an app, and read-only only bars writes, so a dangerous GET on a workspace-level path
 * escapes both.
 */
export const PAT_APP_VIEWER_FEATURES: Partial<Record<MODULES, ReadonlySet<string>>> = {
  // Every read except APP_FEATURE.GET, the workspace-wide list: it carries no app id, so the pin
  // cannot fire on it and a pinned session could reach the dashboard and enumerate other apps.
  [MODULES.APP]: new Set<string>([
    APP_FEATURE.GET_ONE,
    APP_FEATURE.GET_BY_SLUG,
    APP_FEATURE.VALIDATE_PRIVATE_APP_ACCESS,
    APP_FEATURE.VALIDATE_RELEASED_APP_ACCESS,
    APP_FEATURE.GET_ASSOCIATED_TABLES,
    APP_FEATURE.GET_APP_AUTHENTICATION_CONFIG,
    APP_FEATURE.GET_RESTRICTED_ACCESS_INFO,
  ]),

  [MODULES.AUTH]: new Set<string>([AUTH_FEATURE.AUTHORIZE]),
  [MODULES.ORGANIZATION_CONSTANT]: new Set<string>([
    ORGANIZATION_CONSTANT_FEATURE.GET_FROM_APP,
    ORGANIZATION_CONSTANT_FEATURE.GET_FROM_ENVIRONMENT,
  ]),
  [MODULES.VERSION]: new Set<string>([VERSION_FEATURE.GET_ONE]),

  [MODULES.DATA_QUERY_FOLDERS]: new Set<string>([DATA_QUERY_FOLDER_FEATURE.GET]),
};

export const PAT_APP_VIEWER_NEVER_GRANTABLE: MODULES[] = [MODULES.PERSONAL_ACCESS_TOKENS];

const APP_VIEWER_MODULES: ReadonlySet<MODULES> = new Set(PAT_APP_VIEWER_MODULES);

export function patAppViewerCanAccess(module: MODULES | undefined, feature?: string): boolean {
  if (!module) return false;
  if (PAT_APP_VIEWER_NEVER_GRANTABLE.includes(module)) return false;
  if (!APP_VIEWER_MODULES.has(module)) return false;
  const allowedFeatures = PAT_APP_VIEWER_FEATURES[module];
  return !allowedFeatures || (!!feature && allowedFeatures.has(feature));
}

const ALLOWED_MODULES: ReadonlySet<MODULES> = new Set(
  PAT_ALLOWED_BUNDLES.flatMap((bundle) => PAT_BUNDLE_MODULES[bundle])
);

const PAT_ALLOWED_FEATURES: Partial<Record<MODULES, ReadonlySet<string>>> = {
  [MODULES.WORKSPACE_BRANCHES]: new Set([BRANCH_FEATURE.LIST_BRANCHES]),
  [MODULES.GROUP_PERMISSIONS]: new Set([
    GROUP_FEATURE.GET_ALL,
    GROUP_FEATURE.GET_ONE,
    GROUP_FEATURE.GET_ALL_GROUP_USER,
    GROUP_FEATURE.CREATE,
    GROUP_FEATURE.UPDATE,
    GROUP_FEATURE.DELETE,
    GROUP_FEATURE.DELETE_GROUP_USER,
    GROUP_FEATURE.DUPLICATE,
    GROUP_FEATURE.GET_ADDABLE_APPS,
    GROUP_FEATURE.GET_ADDABLE_DS,
    GROUP_FEATURE.GET_ALL_GRANULAR_PERMISSIONS,
    GROUP_FEATURE.CREATE_GRANULAR_APP_PERMISSIONS,
    GROUP_FEATURE.CREATE_GRANULAR_DATA_PERMISSIONS,
    GROUP_FEATURE.UPDATE_GRANULAR_APP_PERMISSIONS,
    GROUP_FEATURE.UPDATE_GRANULAR_DATA_PERMISSIONS,
    GROUP_FEATURE.DELETE_GRANULAR_APP_PERMISSIONS,
    GROUP_FEATURE.DELETE_GRANULAR_DATA_PERMISSIONS,
  ]),
  [MODULES.ORGANIZATION_USER]: new Set([
    ORGANIZATION_USER_FEATURE.VIEW_ALL_USERS,
    ORGANIZATION_USER_FEATURE.USER_INVITE,
    ORGANIZATION_USER_FEATURE.USER_UPDATE,
    ORGANIZATION_USER_FEATURE.USER_ARCHIVE,
    ORGANIZATION_USER_FEATURE.USER_UNARCHIVE,
  ]),
};

/**
 * Features a token never reaches inside a module it may otherwise use: decisions a person makes in the browser,
 * because each one decides what may ship. A deny set rather than an allowlist, so the rest of each module stays
 * reachable and a new feature there is not silently dropped.
 */
export const PAT_DENIED_FEATURES: Partial<Record<MODULES, ReadonlySet<string>>> = {
  // "Release anyway" past a failed security gate.
  [MODULES.APP_SECURITY]: new Set<string>([APP_SECURITY_FEATURE.OVERRIDE_GATE]),
  // Approving a review, and releasing without one. Review reads, comments and the rest stay available.
  [MODULES.VERSION]: new Set<string>([VERSION_FEATURE.REVIEW_APPROVE, VERSION_FEATURE.REVIEW_OVERRIDE]),
  // "Publish anyway" past failing app tests.
  [MODULES.CODE_MODE_SOURCE]: new Set<string>([CODE_MODE_SOURCE_FEATURE.OVERRIDE_TESTS]),
};

/** Which bundle a module belongs to, for the denial message. Undefined if unassigned. */
export function patBundleOf(module: MODULES): PAT_BUNDLE | undefined {
  return (Object.keys(PAT_BUNDLE_MODULES) as PAT_BUNDLE[]).find((b) => PAT_BUNDLE_MODULES[b].includes(module));
}

/**
 * Fails CLOSED: a route whose controller carries no @InitModule is denied rather than exempt, so a
 * new endpoint is locked down by default instead of silently escaping the allowlist.
 */
/**
 * The library routes a workspace token reaches, raw or exchanged: what the CLI needs (`tooljet app dev|publish` upload
 * the app's build to its library, `tooljet library` publishes a visual library). The routes themselves hold a Code mode
 * app's library to people who can edit that app (ee/custom-component-libraries/controller.ts), and CASL to builders.
 * Deleting a library and its live stream stay out of tokens.
 */
export const PAT_LIBRARY_FEATURES: ReadonlySet<string> = new Set([
  LIBRARY_FEATURE.CREATE_LIBRARY,
  LIBRARY_FEATURE.FIND_OR_CREATE_LIBRARY,
  LIBRARY_FEATURE.GET_LIBRARY,
  LIBRARY_FEATURE.UPLOAD_DEV_BUNDLE,
  LIBRARY_FEATURE.PUBLISH_REVISION,
]);

export function patCanAccess(module: MODULES | undefined, feature?: string): boolean {
  if (!module) return false;
  // Installed API specs are read-only datasource metadata. Keep plugin administration in its
  // instance-admin bundle while allowing data clients to discover valid query contracts.
  if (module === MODULES.PLUGINS && feature === PLUGIN_FEATURE.GET_SPEC) {
    return PAT_ALLOWED_BUNDLES.includes(PAT_BUNDLE.DATA);
  }
  // The workspace's installed component packs (their manifests) are read-only component metadata the MCP builds its
  // catalogue from. The library authoring a token may do is PAT_LIBRARY_FEATURES, the same whether the token is sent
  // itself or exchanged for a session. An app's own library is also published through code-mode-source (APPS bundle).
  if (module === MODULES.CUSTOM_COMPONENT_LIBRARIES) {
    return (
      (feature === LIBRARY_FEATURE.LIST_LIBRARIES || PAT_LIBRARY_FEATURES.has(feature)) &&
      PAT_ALLOWED_BUNDLES.includes(PAT_BUNDLE.APPS)
    );
  }
  if (!ALLOWED_MODULES.has(module)) return false;
  if (feature && PAT_DENIED_FEATURES[module]?.has(feature)) return false;
  const allowedFeatures = PAT_ALLOWED_FEATURES[module];
  return !allowedFeatures || (!!feature && allowedFeatures.has(feature));
}
