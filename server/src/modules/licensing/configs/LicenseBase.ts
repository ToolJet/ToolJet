import { getTooljetEdition } from '@helpers/utils.helper';
import { TOOLJET_EDITIONS } from '@modules/app/constants';
import { isCodeModeAllowed } from '@modules/code-mode-source/constants';
import {
  DEFAULT_PAGES_LIMIT,
  ENTERPRISE_DEFAULT_PAGES_LIMIT,
  LICENSE_LIMIT,
  LICENSE_TYPE,
  PLANS_BELOW_PRO,
  PLANS_BELOW_TEAM,
} from '@modules/licensing/constants';
import { Terms } from '@modules/licensing/interfaces/terms';
import {
  BUSINESS_PLAN_TERMS,
  ENTERPRISE_PLAN_TERMS,
  WORKFLOW_TEAM_PLAN_TERMS,
} from '@modules/licensing/constants/PlanTerms';

// Gates usage analytics by plan; false gives every EE/Cloud workspace the dashboards.
const APP_USAGE_ANALYTICS_LICENCE_CHECK = true;

export default class LicenseBase {
  private _appsCount: number | string;
  private _tablesCount: number | string;
  private _rowsCount: number | string;
  private _usersCount: number | string;
  private _isAuditLogs: boolean;
  private _maxDurationForAuditLogs: number | string;
  private _isFlexiblePlan: boolean;
  private _isOidc: boolean;
  private _isLdap: boolean;
  private _isSAML: boolean;
  private _isCustomStyling: boolean;
  private _isWhiteLabelling: boolean;
  private _isCustomThemes: boolean;
  private _isServerSideGlobalResolve: boolean;
  private _isMultiEnvironment: boolean;
  private _isMultiPlayerEdit: boolean;
  private _isAutomaticSsoLogin: boolean;
  private _isComments: boolean;
  private _expiryDate: Date;
  private _updatedDate: Date;
  private _editorUsersCount: number | string;
  private _viewerUsersCount: number | string;
  private _superadminUsersCount: number | string;
  private _isLicenseValid: boolean;
  private _workspacesCount: number | string;
  private _domainsList: Array<{ hostname?: string; subpath?: string }>;
  private _type: string;
  private _isGitSync: boolean;
  private _metaData: object;
  private _workflows: object;
  private _features: object;
  private _startDate: Date;
  private _workspaceId: string;
  private _isAi: boolean;
  private _ai: object;
  private _isExternalApis: boolean;
  private _isAppWhiteLabelling: boolean;
  private _isEnvMapping: boolean;
  private _plan: string;
  private _isCustomGroups: boolean;
  private _modules: object;
  private _queryLibrary: Terms['queryLibrary'];
  private _permissions: object;
  private _app: Terms['app'];
  private BASIC_PLAN_TERMS: Partial<Terms>;
  private _isModulesEnabled: boolean;
  private _isScimEnabled: boolean;
  private _isMfaEnabled: boolean;
  private _isCustomDomains: boolean;
  private _isAppUsageAnalytics: boolean;
  private _isStorage: boolean;
  private _isGoogle: boolean;
  private _isGithub: boolean;
  private _isObservability: object;
  private _isGitSyncMultiBranch: boolean;
  private _aiPlan: 'byok' | 'selfhostai' | 'credits';

  constructor(
    BASIC_PLAN_TERMS?: Partial<Terms>,
    licenseData?: Partial<Terms>,
    updatedDate?: Date,
    startDate?: Date,
    expiryDate?: Date,
    plan?: string
  ) {
    this.BASIC_PLAN_TERMS = BASIC_PLAN_TERMS;

    if (process.env.NODE_ENV === 'test' && !licenseData) {
      const now = new Date();
      now.setMinutes(now.getMinutes() + 30);
      // Setting expiry 30 minutes
      this._expiryDate = now;
      this._isAuditLogs = true;
      this._isOidc = true;
      this._isLdap = true;
      this._isGitSync = true;
      this._isCustomStyling = true;
      this._isWhiteLabelling = true;
      this._isCustomThemes = true;
      this._isServerSideGlobalResolve = true;
      this._isLicenseValid = true;
      this._isMultiEnvironment = true;
      this._isAutomaticSsoLogin = true;
      this._isAi = true;
      this._aiPlan = 'credits';
      this._isExternalApis = true;
      this._isAppWhiteLabelling = true;
      this._isCustomDomains = true;
      this._isAppUsageAnalytics = true;
      this._isStorage = true;
      this._plan = plan;
      return;
    }
    if (!licenseData) {
      this._isLicenseValid = false;
      this._type = LICENSE_TYPE.BASIC;
      return;
    }
    this._expiryDate = expiryDate
      ? new Date(expiryDate)
      : licenseData?.expiry
        ? new Date(`${licenseData?.expiry} 23:59:59`)
        : null;
    this._startDate = startDate;
    this._isFlexiblePlan = licenseData?.plan?.isFlexible === true;
    this._appsCount = licenseData?.apps;
    this._usersCount = licenseData?.users?.total;
    this._tablesCount = licenseData?.database?.table;
    this._rowsCount = licenseData?.database?.row;
    this._editorUsersCount = licenseData?.users?.editor;
    this._viewerUsersCount = licenseData?.users?.viewer;
    this._superadminUsersCount = licenseData?.users?.superadmin;
    this._updatedDate = updatedDate;
    this._isLicenseValid = true;
    this._workspacesCount = licenseData?.workspaces;
    this._type = licenseData?.type || LICENSE_TYPE.BASIC;
    this._plan = plan || licenseData?.plan?.name;
    this._domainsList = licenseData?.domains;
    this._metaData = licenseData?.meta;
    this._workflows = licenseData?.workflows;
    this._workspaceId = licenseData?.workspaceId;
    this._features = licenseData?.features;
    this._ai = licenseData?.ai;
    this._modules = licenseData?.modules;
    this._queryLibrary = licenseData?.queryLibrary;
    this._isModulesEnabled = licenseData?.modules?.enabled;
    this._permissions = licenseData?.permissions;
    this._app = licenseData?.app;
    this._isCustomGroups = this.getPermissionValue('customGroups');
    this._isObservability = licenseData?.observability;

    // Features
    this._isAuditLogs = this.getFeatureValue('auditLogs');
    this._maxDurationForAuditLogs = this._isAuditLogs !== false ? licenseData?.auditLogs?.maximumDays : 0;
    this._isOidc = this.getFeatureValue('oidc');
    this._isLdap = this.getFeatureValue('ldap');
    this._isSAML = this.getFeatureValue('saml');
    this._isGoogle = this.getFeatureValue('google');
    this._isGithub = this.getFeatureValue('github');
    this._isCustomStyling = this.getFeatureValue('customStyling');
    this._isWhiteLabelling = this.getFeatureValue('whiteLabelling');
    this._isAppWhiteLabelling = this.getFeatureValue('appWhiteLabelling');
    this._isCustomThemes = this.getFeatureValue('customThemes');
    this._isServerSideGlobalResolve = this.getFeatureValue('serverSideGlobalResolve');
    this._isMultiEnvironment = this.getFeatureValue('multiEnvironment');
    this._isMultiPlayerEdit = this.getFeatureValue('multiPlayerEdit');
    const automaticSsoLoginFlag = this._features?.['automaticSsoLogin'];
    this._isAutomaticSsoLogin =
      typeof automaticSsoLoginFlag === 'boolean' ? automaticSsoLoginFlag : this.automaticSsoLoginDefault;
    this._isComments = this.getFeatureValue('comments');
    this._isGitSync = this.getFeatureValue('gitSync');
    this._isGitSyncMultiBranch = this.getFeatureValue('gitSyncMultiBranch');
    this._isAi = this.getFeatureValue('ai');
    this._isExternalApis = this.getFeatureValue('externalApi');
    this._isScimEnabled = this.getFeatureValue('scim');
    // Strict opt-in, unlike getFeatureValue(): licenses issued before MFA existed have no
    // `features.mfa` key at all, and getFeatureValue() defaults an absent key to true for
    // non-flexible plans - which would silently turn MFA on for every pre-existing license.
    this._isMfaEnabled = (this._features as any)?.mfa === true;
    this._isCustomDomains = this.getFeatureValue('customDomains');
    this._isAppUsageAnalytics = this.getFeatureValue('appUsageAnalytics');
    // No feature flag: any active licence has Storage. Basic plan and Cloud are decided in the getter.
    this._isStorage = true;
    this._isEnvMapping = this.getFeatureValue('workspaceEnv');
    this._aiPlan = (licenseData?.ai as any)?.plan || 'credits';
  }

  private getFeatureValue(key: string) {
    if (!this._features || this._features[key] === false) {
      return false;
    }
    if (this._isFlexiblePlan && !this._features[key]) {
      return false;
    }
    return true;
  }
  private getPermissionValue(key: string) {
    if (!this._permissions) {
      return true;
    }
    if (this._permissions[key] === false) {
      return false;
    }
    if (this._isFlexiblePlan && !this._permissions[key]) {
      return false;
    }
    return true;
  }

  public get customGroups(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.permissions?.customGroups;
    }
    return this._isCustomGroups;
  }

  public get modules(): object {
    if (this.IsBasicPlan) {
      return this.BASIC_PLAN_TERMS.modules;
    }
    if (!this._modules) {
      return {
        enabled: true,
      }; //Not passed set to true for older licenses and trial
    }
    return this._modules;
  }

  public get appPermissionComponent(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.app?.permissions?.component;
    }
    if (!this._app) {
      return true; //Not passed set to true for older licenses and trial
    }
    return !!this._app['permissions']?.component;
  }

  public get appPermissionQuery(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.app?.permissions?.query;
    }
    if (!this._app) {
      return true; //Not passed set to true for older licenses and trial
    }
    return !!this._app['permissions']?.query;
  }

  public get appPermissionPages(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.app?.permissions?.pages;
    }
    if (!this._app) {
      return true; //Not passed set to true for older licenses and trial
    }
    return !!this._app['permissions']?.pages;
  }

  public get appPagesEnabled(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.app?.pages?.enabled;
    }
    if (!this._app) {
      return true; //Not passed set to true for older licenses and trial
    }
    return !!this._app['pages']?.enabled;
  }

  public get appPagesLimit(): number | string {
    if (this.IsBasicPlan) {
      return this.BASIC_PLAN_TERMS.app?.pages?.count || LICENSE_LIMIT.UNLIMITED;
    }
    return this._app?.['pages']?.count || this.defaultPagesLimit;
  }

  public get appPageGroupsLimit(): number | string {
    if (this.IsBasicPlan) {
      return this.BASIC_PLAN_TERMS.app?.pages?.groupCount || LICENSE_LIMIT.UNLIMITED;
    }
    return this._app?.['pages']?.groupCount || this.defaultPagesLimit;
  }

  protected get isEnterprisePlan(): boolean {
    return this.licenseType === LICENSE_TYPE.ENTERPRISE;
  }

  // Used when the licence has no automaticSsoLogin flag.
  protected get automaticSsoLoginDefault(): boolean {
    return this.isEnterprisePlan;
  }

  private get defaultPagesLimit(): number {
    return this.isEnterprisePlan ? ENTERPRISE_DEFAULT_PAGES_LIMIT : DEFAULT_PAGES_LIMIT;
  }

  private getEnterpriseOnlyFlag(value: unknown): boolean {
    return typeof value === 'boolean' ? value : this.isEnterprisePlan;
  }

  public get appPagesHeaderAndLogoEnabled(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.app?.pages?.features?.appHeaderAndLogo;
    }
    if (!this._app) {
      return true; //Not passed set to true for older licenses and trial
    }
    return !!this._app['pages']?.features?.appHeaderAndLogo;
  }

  public get appPagesAddNavGroupEnabled(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.app?.pages?.features?.addNavGroup;
    }
    if (!this._app) {
      return true; //Not passed set to true for older licenses and trial
    }
    return !!this._app['pages']?.features?.addNavGroup;
  }

  public get canvasPageHeaderEnabled(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.app?.pages?.features?.canvasPageHeader;
    }

    return !!this._app?.['pages']?.features?.canvasPageHeader;
  }

  public get canvasPageFooterEnabled(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.app?.pages?.features?.canvasPageFooter;
    }

    return !!this._app?.['pages']?.features?.canvasPageFooter;
  }

  public get queryLibraryEnabled(): boolean {
    if (this.IsBasicPlan) {
      return this.BASIC_PLAN_TERMS.queryLibrary?.enabled === true;
    }
    // Only an absent object opts valid older licenses in; malformed present terms deny access.
    return this._queryLibrary === undefined || this._queryLibrary?.enabled === true;
  }

  public get moduleEnabled(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.modules?.enabled;
    }
    if (!this._modules) {
      return true; //Not passed set to true for older licenses and trial
    }
    return !!this._isModulesEnabled;
  }
  public get plan(): string {
    if (this.IsBasicPlan) {
      return LICENSE_TYPE.BASIC;
    }
    return this._plan;
  }

  public get isExpired(): boolean {
    return this._expiryDate && new Date().getTime() > this._expiryDate.getTime();
  }

  public get isValid(): boolean {
    return this._isLicenseValid;
  }

  public get apps(): number | string {
    if (this.IsBasicPlan) {
      return this.BASIC_PLAN_TERMS.apps || this._appsCount || LICENSE_LIMIT.UNLIMITED;
    }
    return this._appsCount || LICENSE_LIMIT.UNLIMITED;
  }

  public get tables(): number | string {
    if (this.IsBasicPlan) {
      return this.BASIC_PLAN_TERMS.database?.table || this._tablesCount || LICENSE_LIMIT.UNLIMITED;
    }
    return this._tablesCount || LICENSE_LIMIT.UNLIMITED;
  }

  public get rows(): number | string {
    if (this.IsBasicPlan) {
      return this.BASIC_PLAN_TERMS.database?.row || this._rowsCount || LICENSE_LIMIT.UNLIMITED;
    }
    return this._rowsCount || LICENSE_LIMIT.UNLIMITED;
  }

  public get maxDurationForAuditLogs(): number | string {
    if (this.IsBasicPlan) {
      return this.BASIC_PLAN_TERMS.auditLogs?.maximumDays || 0;
    }
    const maxDuration =
      typeof this._maxDurationForAuditLogs === 'string'
        ? parseInt(this._maxDurationForAuditLogs, 10)
        : this._maxDurationForAuditLogs;

    if (this.licenseType != LICENSE_TYPE.BUSINESS) {
      return maxDuration <= ENTERPRISE_PLAN_TERMS.auditLogs.maximumDays
        ? maxDuration
        : ENTERPRISE_PLAN_TERMS.auditLogs.maximumDays;
    } else {
      return maxDuration <= BUSINESS_PLAN_TERMS.auditLogs.maximumDays
        ? maxDuration
        : BUSINESS_PLAN_TERMS.auditLogs.maximumDays;
    }
  }

  public get users(): number | string {
    if (this.IsBasicPlan) {
      return this.BASIC_PLAN_TERMS.users?.total || this._usersCount || LICENSE_LIMIT.UNLIMITED;
    }
    return this._usersCount || LICENSE_LIMIT.UNLIMITED;
  }

  public get editorUsers(): number | string {
    if (this.IsBasicPlan) {
      return this.BASIC_PLAN_TERMS.users?.editor || this._editorUsersCount || LICENSE_LIMIT.UNLIMITED;
    }
    return this._editorUsersCount || LICENSE_LIMIT.UNLIMITED;
  }

  public get viewerUsers(): number | string {
    if (this.IsBasicPlan) {
      return this.BASIC_PLAN_TERMS.users?.viewer || this._viewerUsersCount || LICENSE_LIMIT.UNLIMITED;
    }
    return this._viewerUsersCount || LICENSE_LIMIT.UNLIMITED;
  }

  public get superadminUsers(): number | string {
    if (this.IsBasicPlan) {
      return this.BASIC_PLAN_TERMS.users?.superadmin || this._superadminUsersCount || LICENSE_LIMIT.UNLIMITED;
    }
    return this._superadminUsersCount || LICENSE_LIMIT.UNLIMITED;
  }

  public get workspaces(): number | string {
    if (this.IsBasicPlan) {
      return this.BASIC_PLAN_TERMS.workspaces || this._workspacesCount || LICENSE_LIMIT.UNLIMITED;
    }
    return this._workspacesCount || LICENSE_LIMIT.UNLIMITED;
  }

  public get workspaceId(): string {
    return this._workspaceId;
  }

  public get domains(): Array<{ hostname?: string; subpath?: string }> {
    if (this.IsBasicPlan) {
      return this.BASIC_PLAN_TERMS.domains || this._domainsList || [];
    }
    return this._domainsList || [];
  }

  public get auditLogs(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.auditLogs;
    }
    return this._isAuditLogs;
  }

  public get oidc(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.oidc;
    }
    return this._isOidc;
  }

  public get ldap(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.ldap;
    }
    return this._isLdap;
  }

  public get google(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.google;
    }
    return this._isGoogle;
  }

  public get github(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.github;
    }
    return this._isGithub;
  }

  public get observabilityEnabled(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS?.observability?.enabled;
    }
    if (!this._isObservability) {
      return true; //Not passed set to true for older licenses and trial
    }
    return !!this._isObservability['enabled'];
  }

  public get gitSync(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.gitSync;
    }
    return this._isGitSync;
  }

  public get queryFolders(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.queryFolders;
    }

    if (this._features?.['queryFolders'] === undefined) {
      return false;
    }
    return !!this._features?.['queryFolders'];
  }

  // Missing from the license means off: no cache reads or writes.
  public get queryResponseCache(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.queryResponseCache;
    }
    return !!this._features?.['queryResponseCache'];
  }

  public get customComponentLibraries(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.app?.features?.customComponentLibraries;
    }

    if (this._app?.features?.customComponentLibraries === undefined) {
      return false;
    }
    return !!this._app?.features?.customComponentLibraries;
  }

  // App tests (Build with tests, test runs, the release gate): trial and Team and above. A licence can set it
  // either way; without that term it follows the plan.
  public get appTests(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS?.app?.features?.appTests;
    }
    const term = this._app?.features?.appTests;
    if (term !== undefined) {
      return !!term;
    }
    return !PLANS_BELOW_TEAM.includes(this._plan?.toLowerCase());
  }

  // Version compare, AI-turn snapshots and reviews: trial and Pro and above. A licence can set it
  // either way; without that term it follows the plan, so existing licences need no reissue.
  public get versionReview(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS?.app?.features?.versionReview;
    }
    const term = this._app?.features?.versionReview;
    if (term !== undefined) {
      return !!term;
    }
    return !PLANS_BELOW_PRO.includes(this._plan?.toLowerCase());
  }

  public get saml(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.saml;
    }
    return this._isSAML;
  }

  public get multiEnvironment(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.multiEnvironment;
    }
    return this._isMultiEnvironment;
  }

  public get automaticSsoLogin(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.automaticSsoLogin;
    }
    return this._isAutomaticSsoLogin;
  }

  public get customStyling(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.customStyling;
    }
    return this._isCustomStyling;
  }

  public get whiteLabelling(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.whiteLabelling;
    }
    return this._isWhiteLabelling;
  }

  public get appWhiteLabelling(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.appWhiteLabelling;
    }
    return this._isAppWhiteLabelling;
  }

  public get customThemes(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.customThemes;
    }
    return this._isCustomThemes;
  }

  public get serverSideGlobalResolve(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.serverSideGlobalResolve;
    }
    return this._isServerSideGlobalResolve;
  }
  public get externalApis(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.externalApi;
    }
    return this._isExternalApis;
  }

  public get scim(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.scim;
    }
    return this._isScimEnabled;
  }

  public get mfa(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.mfa;
    }
    return this._isMfaEnabled;
  }

  public get customDomains(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.customDomains;
    }
    return this._isCustomDomains;
  }

  public get appUsageAnalytics(): boolean {
    if (!APP_USAGE_ANALYTICS_LICENCE_CHECK) return true;
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.appUsageAnalytics;
    }
    const isEnterpriseOrTrial = this.isEnterprisePlan || this.licenseType === LICENSE_TYPE.TRIAL;
    return isEnterpriseOrTrial && this._isAppUsageAnalytics;
  }

  public get storage(): boolean {
    // Storage is EE only for now; Cloud stored terms predate the key and would read as on.
    if (getTooljetEdition() === TOOLJET_EDITIONS.Cloud) return false;
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.storage;
    }
    return this._isStorage;
  }

  public get multiPlayerEdit(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.multiPlayerEdit;
    }
    return this._isMultiPlayerEdit;
  }

  public get comments(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.comments;
    }
    return this._isComments;
  }

  public get ai(): object {
    return this._ai || {};
  }

  public get aiFeature(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.features?.ai;
    }
    return this._isAi;
  }

  public get aiPlan(): 'byok' | 'selfhostai' | 'credits' {
    if (this.IsBasicPlan) {
      return (this.BASIC_PLAN_TERMS.ai?.plan as 'byok' | 'selfhostai' | 'credits') || 'credits';
    }
    return this._aiPlan || 'credits';
  }

  /** The licence's raw `features.aiCreditLimits` value. */
  protected get aiCreditLimitsFlag(): unknown {
    return (this._features as any)?.aiCreditLimits;
  }

  /** Per-builder AI credit limits, self-hosted: Enterprise and trial; Team (business) and basic don't. */
  // Strict opt-in, like mfa: the licence must set `features.aiCreditLimits: true`; a missing key is off.
  // Cloud overrides this in OrganizationLicense.
  public get aiCreditLimits(): boolean {
    if (!this.aiFeature || this.IsBasicPlan || this.aiCreditLimitsFlag !== true) return false;
    return this.licenseType === LICENSE_TYPE.ENTERPRISE || this.licenseType === LICENSE_TYPE.TRIAL;
  }

  public get updatedAt(): Date {
    return this._updatedDate;
  }

  public get licenseType(): string {
    if (!this.isValid || this.isExpired) {
      return LICENSE_TYPE.BASIC;
    }
    return this._type || LICENSE_TYPE.ENTERPRISE;
  }

  // The license's own type, kept after expiry (licenseType reports BASIC by then).
  public get termsType(): string {
    return this._type;
  }

  public get features(): object {
    return {
      openid: this.oidc,
      auditLogs: this.auditLogs,
      ldap: this.ldap,
      saml: this.saml,
      customStyling: this.customStyling,
      whiteLabelling: this.whiteLabelling,
      customThemes: this.customThemes,
      serverSideGlobalResolve: this.serverSideGlobalResolve,
      multiEnvironment: this.multiEnvironment,
      multiPlayerEdit: this.multiPlayerEdit,
      automaticSsoLogin: this.automaticSsoLogin,
      gitSync: this.gitSync,
      gitSyncMultiBranch: this.gitSyncMultiBranch,
      comments: this.comments,
      ai: this.aiFeature,
      appWhiteLabelling: this.appWhiteLabelling,
      modulesEnabled: this.moduleEnabled,
      queryLibraryEnabled: this.queryLibraryEnabled,
      customGroups: this.customGroups,
      appPagesAddNavGroupEnabled: this.appPagesAddNavGroupEnabled,
      appPagesHeaderAndLogoEnabled: this.appPagesHeaderAndLogoEnabled,
      canvasPageHeaderEnabled: this.canvasPageHeaderEnabled,
      canvasPageFooterEnabled: this.canvasPageFooterEnabled,
      appPagesEnabled: this.appPagesEnabled,
      appPermissionComponent: this.appPermissionComponent,
      appPermissionQuery: this.appPermissionQuery,
      appPermissionPages: this.appPermissionPages,
      appPagesLimit: this.appPagesLimit,
      appPageGroupsLimit: this.appPageGroupsLimit,
      workflowsEnabled: this.getWorkflowsEnabled(),
      customDomain: this.customDomains,
      appUsageAnalytics: this.appUsageAnalytics,
      storage: this.storage,
      promote: this.canPromote,
      release: this.canRelease,
      google: this.google,
      github: this.github,
      externalApis: this.externalApis,
      scim: this.scim,
      mfa: this.mfa,
      observabilityEnabled: this.observabilityEnabled,
      appHistory: this.appHistory,
      appJsLibraries: this.appJsLibraries,
      queryFolders: this.queryFolders,
      queryResponseCache: this.queryResponseCache,
      workspaceEnv: this.workspaceEnv,
      customComponentLibraries: this.customComponentLibraries,
      // Not licence terms: what this server's edition supports (code-mode-source/constants).
      codeAppsDevTrack: isCodeModeAllowed(),
      codeModeApps: isCodeModeAllowed(),
      versionReview: this.versionReview,
      appTests: this.appTests,
      aiPlan: this.aiPlan,
      aiCreditLimits: this.aiCreditLimits,
      publicApp: this.publicApp,
    };
  }

  public get expiry(): Date {
    return this._expiryDate;
  }

  public get metaData(): object {
    return this._metaData;
  }

  public get terms(): object {
    return {
      appsCount: this.apps,
      tablesCount: this.tables,
      rowsCount: this.rows,
      usersCount: this.users,
      auditLogsEnabled: this.auditLogs,
      maxDurationForAuditLogs: this.maxDurationForAuditLogs,
      oidcEnabled: this.oidc,
      ldapEnabled: this.ldap,
      samlEnabled: this.saml,
      customStylingEnabled: this.customStyling,
      customThemesEnabled: this.customThemes,
      serverSideGlobalResolveEnabled: this.serverSideGlobalResolve,
      multiEnvironmentEnabled: this.multiEnvironment,
      multiPlayerEditEnabled: this.multiPlayerEdit,
      commentsEnabled: this.comments,
      expiryDate: this._expiryDate,
      isExpired: this.isExpired,
      isLicenseValid: this._isLicenseValid,
      editorUsers: this.editorUsers,
      viewerUsers: this.viewerUsers,
      workspacesCount: this.workspaces,
      workflows: this.workflows,
      startDate: this.startDate,
      appHistoryEnabled: this.appHistory,
      appJsLibrariesEnabled: this.appJsLibraries,
    };
  }

  public get startDate(): Date {
    return this._startDate;
  }

  private get IsBasicPlan(): boolean {
    return !this.isValid || this.isExpired;
  }

  public get workflows(): object {
    if (this.IsBasicPlan || this.licenseType === LICENSE_TYPE.TRIAL) {
      return this.BASIC_PLAN_TERMS.workflows;
    }
    return this._workflows ?? WORKFLOW_TEAM_PLAN_TERMS.workflows;
  }

  public getWorkflowsEnabled(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.workflows?.enabled;
    }
    // If "enabled" is undefined or missing, return true
    if (this._workflows?.['enabled'] === undefined) {
      return true;
    }
    return !!this._workflows?.['enabled'];
  }
  public get canPromote(): boolean {
    return this.canRelease;
  }

  public get canRelease(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.app?.features?.release;
    }
    return this.getEnterpriseOnlyFlag(this._app?.features?.release);
  }

  // App history: trial and Pro and above, like version compare (AI turns are compared and undone through
  // history). A licence can set it either way; without that term it follows the plan.
  public get appHistory(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.app?.features?.history;
    }
    const term = this._app?.features?.history;
    if (term !== undefined) {
      return !!term;
    }
    return !PLANS_BELOW_PRO.includes(this._plan?.toLowerCase());
  }

  public get workspaceEnv(): boolean {
    return true;
  }

  public get appJsLibraries(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.app?.features?.jsLibraries;
    }

    if (this._app?.features?.jsLibraries === undefined) {
      return false;
    }
    return !!this._app?.features?.jsLibraries;
  }

  public get gitSyncMultiBranch(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS?.features?.gitSync && !!this.BASIC_PLAN_TERMS?.features?.gitSyncMultiBranch;
    }
    return !!this._isGitSync && !!this._isGitSyncMultiBranch;
  }

  public get publicApp(): boolean {
    if (this.IsBasicPlan) {
      return !!this.BASIC_PLAN_TERMS.app?.features?.publicApp;
    }

    if (this._app?.features?.publicApp === undefined) {
      return false;
    }
    return !!this._app?.features?.publicApp;
  }
}
