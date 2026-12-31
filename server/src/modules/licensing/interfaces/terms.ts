import { LICENSE_TYPE } from '../constants';

export interface Terms {
  queryLibrary?: { enabled: boolean };
  expiry: string; // YYYY-MM-DD
  apps?: number | string;
  workspaces?: number | string;
  workspaceId?: string;
  users?: {
    total?: number | string;
    editor?: number | string;
    viewer?: number | string;
    superadmin?: number | string;
  };
  database?: {
    table?: number | string;
    row?: number | string;
  };
  domains?: Array<{ hostname?: string; subpath?: string }>;
  features?: {
    oidc?: boolean;
    auditLogs?: boolean;
    ldap?: boolean;
    saml?: boolean;
    customStyling?: boolean;
    whiteLabelling?: boolean;
    multiEnvironment?: boolean;
    multiPlayerEdit?: boolean;
    gitSync?: boolean;
    gitSyncMultiBranch?: boolean;
    workspaceEnv?: boolean;
    comments?: boolean;
    customThemes?: boolean;
    serverSideGlobalResolve?: boolean;
    ai?: boolean;
    externalApi?: boolean;
    appWhiteLabelling?: boolean;
    scim?: boolean;
    mfa?: boolean;
    aiCreditLimits?: boolean;
    customDomains?: boolean;
    appUsageAnalytics?: boolean;
    storage?: boolean;
    google?: boolean;
    github?: boolean;
    observability?: boolean;
    queryFolders?: boolean;
    queryResponseCache?: boolean;
    automaticSsoLogin?: boolean;
  };
  type?: LICENSE_TYPE;
  plan?: {
    name?: string;
    isFlexible: boolean;
  };
  auditLogs?: {
    maximumDays?: number | string;
  };
  app?: {
    pages: {
      enabled: boolean;
      count: number | string;
      groupCount?: number | string;
      features: {
        appHeaderAndLogo: boolean;
        addNavGroup: boolean;
        canvasPageHeader?: boolean;
        canvasPageFooter?: boolean;
      };
    };
    permissions: {
      component: boolean;
      query: boolean;
      pages: boolean;
    };
    features?: {
      promote: boolean;
      release: boolean;
      history: boolean;
      jsLibraries: boolean;
      publicApp: boolean;
      customComponentLibraries?: boolean;
      versionReview?: boolean;
      appTests?: boolean;
    };
    components?: {
      navigation: boolean;
    };
  };
  modules?: {
    enabled: boolean;
  };
  permissions?: {
    customGroups: boolean;
  };
  observability?: {
    enabled: boolean;
  };
  meta?: {
    customerName?: string;
    generatedFrom?: 'API';
    customerId?: string;
    createdBy?: string;
    // Monthly AI credits per builder; set on cloud licenses sold on the plan limits from the cutoff.
    aiCreditsPerBuilder?: number;
  };
  workflows?: {
    enabled?: boolean;
    execution_timeout?: number;
    workspace?: {
      total?: number | string;
      daily_executions?: number | string;
      monthly_executions?: number | string;
    };
    instance?: {
      total?: number | string;
      daily_executions?: number | string;
      monthly_executions?: number | string;
    };
  };
  ai?: {
    apiKey?: string;
    plan?: 'byok' | 'selfhostai' | 'credits';
  };
}
