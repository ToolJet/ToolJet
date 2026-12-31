export const PLAN_DETAILS = {
  plans: [
    {
      id: 'basic',
      name: 'Basic Plan',
      builderPrice: 0,
      endUserPrice: 0,
      billingCycle: 'month',
      perUser: true,
      features: [
        '2 builders',
        '50 end users',
        '2 apps',
        '30 shared AI credits/month',
        'Pre-defined user roles',
        'Community support via Slack',
      ],
      additionalInfo: null,
    },
    {
      id: 'flexible',
      name: 'Pro',
      builderPrice: 79,
      endUserPrice: null,
      billingCycle: 'month',
      perUser: false,
      features: [
        'All Free features, plus',
        'Unlimited builders',
        'An additional 50 end users',
        'Up to 5 apps',
        '200 AI credits per builder/month',
        'Custom styling',
        'Application white labelling',
        'Version control',
        'Email support',
      ],
    },
    {
      id: 'business',
      name: 'Team',
      builderPrice: 199,
      billingCycle: 'month',
      perUser: true,
      features: [
        'All Pro features, plus',
        'Unlimited end users',
        'Unlimited apps',
        '500 AI credits per builder/month',
        'SSO integration',
        'Custom user groups',
        'Entire platform white labelling',
        'Super admin dashboard',
        'Audit logs',
        'Git sync',
        'Multi-environment (dev/staging/prod)',
        'Priority support portal access',
      ],
      additionalInfo: {
        discount: {
          yearly: 20,
        },
      },
    },
    {
      id: 'enterprise',
      name: 'Enterprise',
      builderPrice: null,
      endUserPrice: null,
      billingCycle: null,
      perUser: null,
      features: [
        'All team features, plus',
        'Custom AI credits',
        'Custom AI model options',
        'Multi-instance deployments',
        'Air-gapped deployment',
        'Custom data retention policies',
        'Premium SLAs',
        'Optional: support manager',
        'Optional: Dedicated expert',
        'Optional: Custom training',
      ],
      additionalInfo: {
        customPricing: true,
      },
    },
  ],
  currentPlan: 'basic',
};

export const LICENSE_TRIAL_API = process.env.TJ_LICENSE_TRIAL_API || 'https://albecs.tooljet.com/api/license/trial';

// A new field that changes the released app or released version response also goes in
// VIEWER_LICENSE_FIELDS (apps/app-data-revision.ts), or viewers keep a stale cached app.
export enum LICENSE_FIELD {
  IS_EXPIRED = 'expired',
  APP_COUNT = 'appCount',
  TABLE_COUNT = 'tableCount',
  TJDB_ROW_COUNT = 'tjdbRowCount',
  TOTAL_USERS = 'usersCount',
  EDITORS = 'editorsCount',
  VIEWERS = 'viewersCount',
  OIDC = 'oidcEnabled',
  LDAP = 'ldapEnabled',
  SAML = 'samlEnabled',
  CUSTOM_STYLE = 'customStylingEnabled',
  WHITE_LABEL = 'whitelabellingEnabled',
  CUSTOM_THEMES = 'customThemeEnabled',
  SERVER_SIDE_GLOBAL = 'serverSideGlobalResolveEnabled',
  AUDIT_LOGS = 'auditLogsEnabled',
  MAX_DURATION_FOR_AUDIT_LOGS = 'maxDaysForAuditLogs',
  MULTI_ENVIRONMENT = 'multiEnvironmentEnabled',
  UPDATED_AT = 'updatedAt',
  ALL = 'all',
  USER = 'allUsers',
  VALID = 'valid',
  WORKSPACES = 'workspaces',
  FEATURES = 'features',
  DOMAINS = 'domains',
  STATUS = 'status',
  META = 'metadata',
  WORKFLOWS = 'workflows',
  GIT_SYNC = 'gitSyncEnabled',
  GIT_SYNC_MULTI_BRANCH = 'gitSyncMultiBranchEnabled',
  WORKSPACE_ENV = 'workspaceEnvEnabled',
  AI = 'ai',
  AI_FEATURE = 'aiEnabled',
  AI_PLAN = 'aiPlan',
  EXTERNAL_API = 'externalApiEnabled',
  APP_HISTORY = 'appHistoryEnabled',
  APP_JS_LIBRARIES = 'appJsLibrariesEnabled',
  SCIM = 'scimEnabled',
  MFA = 'mfaEnabled',
  PLAN = 'plan',
  MODULES = 'modulesEnabled',
  QUERY_LIBRARY = 'queryLibraryEnabled',
  CUSTOM_GROUPS = 'customGroupsEnabled',
  APP_PAGES_ENABLED = 'appPagesEnabled',
  APP_PAGES_HEADER_AND_LOGO = 'appPagesHeaderAndLogoEnabled',
  APP_PAGES_NAV_GROUP = 'appPagesAddNavGroupEnabled',
  CANVAS_PAGE_HEADER = 'canvasPageHeaderEnabled',
  CANVAS_PAGE_FOOTER = 'canvasPageFooterEnabled',
  APP_PERMISSIONS_COMPONENT = 'appPermissionComponentEnabled',
  APP_PERMISSIONS_QUERY = 'appPermissionQueryEnabled',
  APP_PERMISSIONS_PAGES = 'appPermissionPagesEnabled',
  CUSTOM_DOMAINS = 'customDomainsEnabled',
  APP_USAGE_ANALYTICS = 'appUsageAnalyticsEnabled',
  STORAGE = 'storageEnabled',
  APP_PAGES_LIMIT = 'appPagesLimit',
  APP_PAGE_GROUPS_LIMIT = 'appPageGroupsLimit',
  GOOGLE = 'googleEnabled',
  GITHUB = 'githubEnabled',
  OBSERVABILITY_ENABLED = 'observabilityEnabled',
  MULTIPLAYER_EDIT = 'multiPlayerEditEnabled',
  QUERY_FOLDERS = 'queryFoldersEnabled',
  QUERY_RESPONSE_CACHE = 'queryResponseCacheEnabled',
  PUBLIC_APP = 'publicAppEnabled',
  AUTOMATIC_SSO_LOGIN = 'automaticSsoLoginEnabled',
  RELEASE = 'releaseEnabled',
  CUSTOM_COMPONENT_LIBRARIES = 'customComponentLibrariesEnabled',
  AI_CREDIT_LIMITS = 'aiCreditLimitsEnabled',
  VERSION_REVIEW = 'versionReviewEnabled',
  APP_TESTS = 'appTestsEnabled',
}

export enum LICENSE_LIMITS_LABEL {
  //Users
  USERS = 'Total Users',
  SUPERADMINS = 'Superadmins',
  EDIT_USERS = 'Builders',
  END_USERS = 'End Users',
  SUPERADMIN_USERS = 'Super Admins',

  //Apps
  APPS = 'Apps',
  WORKFLOWS = 'Workflows',
  PAGES = 'Pages per App',
  PAGE_GROUPS = 'Page groups per App',

  //Workspaces
  WORKSPACES = 'Workspaces',

  //Tables
  TABLES = 'Tables',

  //Rows
  ROWS = 'Rows',
}

export enum LICENSE_TYPE {
  BASIC = 'basic',
  TRIAL = 'trial',
  ENTERPRISE = 'enterprise',
  BUSINESS = 'business',
}

// Plans below Pro. Features "on Pro and above" are off on these and on an expired or missing
// licence (plan 'basic'); a trial has no plan name, so it gets them.
export const PLANS_BELOW_PRO: readonly string[] = [LICENSE_TYPE.BASIC, 'starter', 'basicplus'];

// Plans below Team, for features "on Team and above". A trial has no plan name, so it gets them.
export const PLANS_BELOW_TEAM: readonly string[] = [...PLANS_BELOW_PRO, 'pro'];

export enum LICENSE_LIMIT {
  UNLIMITED = 'UNLIMITED',
}

export const NON_ENTERPRISE_PLANS = ['basic', 'starter', 'basicplus', 'pro', 'team'];

export const ENTERPRISE_DEFAULT_PAGES_LIMIT = 100;
export const DEFAULT_PAGES_LIMIT = 20;

export enum FEATURE_KEY {
  GET_LICENSE = 'get_license',
  GET_PLANS = 'get_plans',
  GET_ACCESS = 'get_access',
  GET_DOMAINS = 'get_domains',
  GET_TERMS = 'get_terms',
  UPDATE_LICENSE = 'update_license',
  UPDATE_ENV_LICENSE_SETTING = 'update_env_license_setting',
  GET_APP_LIMITS = 'get_app_limits',
  GET_PAGE_LIMITS = 'get_page_limits',
  CHECK_AUDIT_LOGS_LICENSE = 'check_audit_logs_license',
  GET_AUDIT_LOGS_MAX_DURATION = 'get_audit_logs_max_duration',
  GET_ORGANIZATION_LIMITS = 'get_organization_limits',
  GET_USER_LIMITS = 'get_user_limits',
  GET_WORKFLOW_LIMITS = 'get_workflow_limits',
  GENERATE_CLOUD_TRIAL_LICENSE = 'generate_cloud_trial_license',
  GENERATE_EE_TRIAL_LICENSE = 'generate_ee_trial_license',
  GET_SELFHOST_CUSTOMER = 'getSelfhostCustomer',
  CAN_START_CLOUD_TRIAL = 'can_start_cloud_trial',
}

export const ORGANIZATION_INSTANCE_KEY = 'INSTANCE';

/**
 * The body of the 403 for a request that needs multi-environment on a workspace without it. `reason` is the
 * machine-readable part (AllExceptionsFilter forwards it); clients branch on it, never on `message`.
 */
export const MULTI_ENV_LICENSE_REQUIRED = {
  message: 'Multi-environment is not enabled for this organization. Please contact the super admin.',
  reason: 'MULTI_ENV_LICENSE_REQUIRED',
} as const;
