import { McpDelegationGuard } from '@modules/mcp-oauth/delegation.guard';
import { McpOAuthScopeInterceptor } from '@modules/mcp-oauth/scope.interceptor';
import { McpOAuthModule } from '@modules/mcp-oauth/module';
import { APP_GUARD, APP_INTERCEPTOR, DiscoveryModule } from '@nestjs/core';
import { PatScopeInterceptor } from '@modules/personal-access-tokens/interceptors/pat-scope.interceptor';
import { AuditInterceptor } from '@modules/audit-logs/events/interceptor';
import { AuditEventsModule } from '@modules/audit-logs/events/module';
import { OnModuleInit, DynamicModule, NestModule, MiddlewareConsumer } from '@nestjs/common';
import { GetConnection } from './database/getConnection';
import { ShutdownHook } from './schedulers/shut-down.hook';
import { AppModuleLoader } from './loader';
import { getTooljetEdition } from '@helpers/utils.helper';
import { TOOLJET_EDITIONS } from '@modules/app/constants';
import { InstanceSettingsModule } from '@modules/instance-settings/module';
import { SsrfModule } from '@modules/ssrf/module';
import { AbilityModule } from '@modules/ability/module';
import { LicenseModule } from '@modules/licensing/module';
import { AppConfigModule } from '@modules/configs/module';
import { OrganizationsModule } from '@modules/organizations/module';
import { MetaModule } from '@modules/meta/module';
import { SessionModule } from '@modules/session/module';
import { EncryptionModule } from '@modules/encryption/module';
import { AppController } from './controller';
import { MigrationRunsController } from './migration-runs/controller';
import { MigrationRunsService } from './migration-runs/service';
import { FeatureAbilityFactory } from './ability';
import { AppService } from './service';
import { AppUtilService } from './util.service';
import { ProfileModule } from '@modules/profile/module';
import { SMTPModule } from '@modules/smtp/module';
import { UsersModule } from '@modules/users/module';
import { FilesModule } from '@modules/files/module';
import { RolesModule } from '@modules/roles/module';
import { GroupPermissionsModule } from '@modules/group-permissions/module';
import { OrganizationUsersModule } from '@modules/organization-users/module';
import { OnboardingModule } from '@modules/onboarding/module';
import { AppEnvironmentsModule } from '@modules/app-environments/module';
import { DataSourcesModule } from '@modules/data-sources/module';
import { LoginConfigsModule } from '@modules/login-configs/module';
import { AuthModule } from '@modules/auth/module';
import { ThemesModule } from '@modules/organization-themes/module';
import { SetupOrganizationsModule } from '@modules/setup-organization/module';
import { FoldersModule } from '@modules/folders/module';
import { WhiteLabellingModule } from '@modules/white-labelling/module';
import { EmailModule } from '@modules/email/module';
import { OrganizationConstantModule } from '@modules/organization-constants/module';
import { FolderAppsModule } from '@modules/folder-apps/module';
import { FolderDataSourcesModule } from '@modules/folder-data-sources/module';
import { DataQueryFoldersModule } from '@modules/data-query-folders/module';
import { PersonalAccessTokensModule } from '@modules/personal-access-tokens/module';
import { AppsModule } from '@modules/apps/module';
import { AppValidationModule } from '@modules/app-validation/module';
import { VersionModule } from '@modules/versions/module';
import { QueryLibraryModule } from '@modules/query-library/module';
import { DataQueriesModule } from '@modules/data-queries/module';
import { PluginsModule } from '@modules/plugins/module';
import { TemplatesModule } from '@modules/templates/module';
import { ImportExportResourcesModule } from '@modules/import-export-resources/module';
import { TooljetDbModule } from '@modules/tooljet-db/module';
import { WorkflowsModule } from '@modules/workflows/module';
import { AiModule } from '@modules/ai/module';
import { CustomStylesModule } from '@modules/custom-styles/module';
import { CodePageSecurityModule } from '@modules/code-page-security/module';
import { AppSecurityModule } from '@modules/app-security/module';
import { CodeModeSourceModule } from '@modules/code-mode-source/module';
import { CustomComponentLibrariesModule } from '@modules/custom-component-libraries/module';
import { BuiltinPacksModule } from '@modules/builtin-packs/module';
import { AppPermissionsModule } from '@modules/app-permissions/module';
import { EventsModule } from '@modules/events/module';
import { ExternalApiModule } from '@modules/external-apis/module';
import { GitSyncModule } from '@modules/git-sync/module';
import { GitSyncConfigsModule } from '@modules/git-sync-configs/module';
import { AppGitModule } from '@modules/app-git/module';
import { WorkspaceBranchesModule } from '@modules/workspace-branches/module';
import { GitSyncWebhookModule } from '@modules/git-sync-webhooks/module';
import { OrganizationPaymentModule } from '@modules/organization-payments/module';
import { CrmModule } from '@modules/CRM/module';
import { ClearSSOResponseScheduler } from '@modules/auth/schedulers/clear-sso-response.scheduler';
import { ClearStaleAiRunsScheduler } from '@modules/ai/schedulers/clear-stale-ai-runs.scheduler';
import { SampleDBScheduler } from '@modules/data-sources/schedulers/sample-db.scheduler';
import { SessionScheduler } from '@modules/session/scheduler';
import { AuditLogsClearScheduler } from '@modules/audit-logs/scheduler';
import { CustomDomainStatusScheduler } from '@modules/custom-domains/scheduler';
import { ModulesModule } from '@modules/modules/module';
import { EmailListenerModule } from '@modules/email-listener/module';
import { InMemoryCacheModule } from '@modules/inMemoryCache/module';
import { OrganizationEnvModule } from '@modules/organization-env/module';
import { reconfigurePostgrest, reconfigurePostgrestWithoutSchemaSync } from '@modules/tooljet-db/helper';
import { isSQLModeDisabled } from '@helpers/tooljet_db.helper';
import { EntityManager } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { InjectEntityManager } from '@nestjs/typeorm';
import { MetricsModule } from '@modules/metrices/module';
import { FrontendMetricsModule } from '@modules/frontend-metrics/module';
import { AppHistoryModule } from '@modules/app-history/module';
import { ScimModule } from '@modules/scim/module';
import { CustomDomainsModule } from '@modules/custom-domains/module';
import { AppUsageAnalyticsModule } from '@modules/app-usage-analytics/module';
import { BullBoardModule } from '@bull-board/nestjs';
import { ExpressAdapter } from '@bull-board/express';
import * as basicAuth from 'express-basic-auth';
import { MfaCleanupScheduler } from '@modules/auth/scheduler';
import { OtelMiddleware } from './middlewares/otel.middleware';
import { MigrationGateMiddleware } from './middlewares/migration-gate.middleware';
import { WorkspaceContextModule } from '@modules/workspace-context/module';
import { NotificationsModule } from '@modules/notifications/module';

export class AppModule implements OnModuleInit, NestModule {
  constructor(
    private configService: ConfigService,
    @InjectEntityManager('tooljetDb')
    private readonly tooljetDbManager: EntityManager
  ) {}

  configure(consumer: MiddlewareConsumer) {
    // MigrationGateMiddleware first: while a deploy is migrating there is nothing worth
    // tracing about a request we are about to reject.
    consumer.apply(MigrationGateMiddleware, OtelMiddleware).forRoutes('*'); // global
  }

  static async register(configs: { IS_GET_CONTEXT: boolean }): Promise<DynamicModule> {
    // Load static and dynamic modules
    const modules = await AppModuleLoader.loadModules(configs);

    /**
     * ████████████████████████████████████████████████████████████████████
     * █                                                                  █
     * █                        MODULE IMPORTS                            █
     * █                                                                  █
     * █   CE/EE/Cloud Implementations should be handled in each module.  █
     * █                                                                  █
     * ████████████████████████████████████████████████████████████████████
     */
    const baseImports = [
      await McpOAuthModule.register(configs),
      await AbilityModule.forRoot(configs),
      await LicenseModule.forRoot(configs),
      await AuditEventsModule.forRoot(configs),
      await FilesModule.register(configs, true),
      await EncryptionModule.register(configs),
      await InstanceSettingsModule.register(configs, true),
      await FoldersModule.register(configs, true),
      await FolderAppsModule.register(configs, true),
      await FolderDataSourcesModule.register(configs, true),
      await DataQueryFoldersModule.register(configs, true),
      await PersonalAccessTokensModule.register(configs, true),
      await SMTPModule.register(configs, true),
      await RolesModule.register(configs, true),
      await GroupPermissionsModule.register(configs, true),
      await AppConfigModule.register(configs, true),
      await SessionModule.register(configs, true),
      await MetaModule.register(configs, true),
      await OrganizationsModule.register(configs, true),
      await ProfileModule.register(configs, true),
      await UsersModule.register(configs, true),
      await OrganizationUsersModule.register(configs, true),
      await OnboardingModule.register(configs, true),
      await AppEnvironmentsModule.register(configs, true),
      await OrganizationConstantModule.register(configs, true),
      await DataSourcesModule.register(configs, true),
      await LoginConfigsModule.register(configs, true),
      await AuthModule.register(configs, true),
      await ThemesModule.register(configs, true),
      await SetupOrganizationsModule.register(configs, true),
      await WhiteLabellingModule.register(configs, true),
      await EmailModule.register(configs),
      await AppValidationModule.register(configs),
      await AppsModule.register(configs, true),
      await VersionModule.register(configs, true),
      await DataQueriesModule.register(configs, true),
      await QueryLibraryModule.register(configs, true),
      await PluginsModule.register(configs, true),
      await ImportExportResourcesModule.register(configs, true),
      await TemplatesModule.register(configs, true),
      await TooljetDbModule.register(configs, true),
      await ModulesModule.register(configs, true),
      await AiModule.register(configs, true),
      await CustomStylesModule.register(configs, true),
      await CodePageSecurityModule.register(configs, true),
      await AppSecurityModule.register(configs, true),
      await CodeModeSourceModule.register(configs, true),
      await CustomComponentLibrariesModule.register(configs, true),
      await BuiltinPacksModule.register(configs, true),
      await AppPermissionsModule.register(configs, true),
      await EventsModule.register(configs),
      await ExternalApiModule.register(configs, true),
      await GitSyncModule.register(configs, true),
      // Registered AFTER GitSyncModule so the legacy /git-sync/finalize/:id and
      // /git-sync/test-connection routes are added to the Express router first; the
      // bare :id routes in GitSyncConfigsModule come later and won't shadow them.
      await GitSyncConfigsModule.register(configs, true),
      await AppGitModule.register(configs, true),
      await WorkspaceBranchesModule.register(configs, true),
      await GitSyncWebhookModule.register(configs, true),
      await CrmModule.register(configs, true),
      await OrganizationPaymentModule.register(configs, true),
      await EmailListenerModule.register(configs),
      await InMemoryCacheModule.register(configs),
      await OrganizationEnvModule.register(configs),
      await AppHistoryModule.register(configs, true),
      await ScimModule.register(configs, true),
      await CustomDomainsModule.register(configs, true),
      await AppUsageAnalyticsModule.register(configs, true),
      await WorkspaceContextModule.register(configs, true),
      await NotificationsModule.register(configs, true),
    ];

    const conditionalImports = [];

    // Outbound requests (SSRF) settings and their runtime publisher. Left out of the migration app context:
    // migrations send no outbound requests, and the publisher's boot read of instance_settings would wait on
    // the migration transaction's own lock forever (fresh install / db:reset hang).
    if (!configs.IS_GET_CONTEXT) {
      conditionalImports.push(await SsrfModule.register(configs, true));
    }

    if (getTooljetEdition() !== TOOLJET_EDITIONS.Cloud) {
      // BullBoard's root instance ('bull_board_instance') must exist whenever any
      // BullBoardModule.forFeature is registered (app-history, git-sync queues) — including in
      // migration/get-context mode, or those forFeature providers fail to resolve. forRoot is
      // lightweight: it wires the dashboard route/adapter, it does not start queue workers or open
      // Redis connections.
      conditionalImports.push(
        BullBoardModule.forRoot({
          route: '/jobs',
          adapter: ExpressAdapter,
          // No password set: no users, so every login is refused.
          middleware: basicAuth({
            challenge: true,
            users: process.env.TOOLJET_QUEUE_DASH_PASSWORD ? { admin: process.env.TOOLJET_QUEUE_DASH_PASSWORD } : {},
          }),
        })
      );

      // The workflow scheduler is the heavy part — it loads every schedule from the DB on boot (a
      // multi-second query) and registers cron timers. That's never needed in migration/get-context
      // mode, where it would idle the shared migration transaction. Nothing else depends on
      // WorkflowsModule, so it's safe to omit there.
      if (!configs.IS_GET_CONTEXT) {
        conditionalImports.push(await WorkflowsModule.register(configs, true));
      }
    }

    if (getTooljetEdition() === TOOLJET_EDITIONS.Cloud) {
      const { SessionTransferModule } = await import('../session-transfer/module');
      conditionalImports.push(await SessionTransferModule.register(configs, true));
    }

    if (process.env.ENABLE_METRICS === 'true') {
      conditionalImports.push(MetricsModule);
    }

    if (process.env.ENABLE_OTEL === 'true') {
      // Frontend metrics receiver — only needed when OTEL is active
      conditionalImports.push(FrontendMetricsModule);
    }

    const imports = [...baseImports, ...conditionalImports];

    // Cron schedulers are pure @Cron providers (nothing depends on them via DI). They are only
    // meaningful with ScheduleModule, which is itself excluded in migration/get-context mode — so
    // omit them there too, keeping the migration context free of background timers.
    const schedulerProviders = configs.IS_GET_CONTEXT
      ? []
      : [
          ClearSSOResponseScheduler,
          ClearStaleAiRunsScheduler,
          SampleDBScheduler,
          SessionScheduler,
          AuditLogsClearScheduler,
          MfaCleanupScheduler,
          CustomDomainStatusScheduler,
        ];

    return {
      module: AppModule,
      imports: [DiscoveryModule, ...modules, ...imports],
      controllers: [AppController, MigrationRunsController],
      providers: [
        /* Bound here rather than in main.ts so enforcement is part of the module graph: any
           consumer that builds this module gets it, including the e2e harness, which never runs
           main.ts. Registering it only at bootstrap made the check depend on the entry point. */
        { provide: APP_GUARD, useClass: McpDelegationGuard },
        { provide: APP_INTERCEPTOR, useClass: McpOAuthScopeInterceptor },
        { provide: APP_INTERCEPTOR, useClass: PatScopeInterceptor },
        { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
        ShutdownHook,
        GetConnection,
        AppService,
        AppUtilService,
        MigrationRunsService,
        FeatureAbilityFactory,
        ...schedulerProviders,
      ],
    };
  }

  async onModuleInit() {
    console.log(`Version: ${globalThis.TOOLJET_VERSION}`);
    console.log(`Initializing server modules 📡 `);

    const tooljtDbUser = this.configService.get('TOOLJET_DB_USER');
    const statementTimeout = this.configService.get('TOOLJET_DB_STATEMENT_TIMEOUT') || 60000;
    const statementTimeoutInSecs = Number.isNaN(Number(statementTimeout)) ? 60 : Number(statementTimeout) / 1000;

    if (isSQLModeDisabled()) {
      await reconfigurePostgrestWithoutSchemaSync(this.tooljetDbManager, {
        user: tooljtDbUser,
        enableAggregates: true,
        statementTimeoutInSecs: statementTimeoutInSecs,
      });
    } else {
      await reconfigurePostgrest(this.tooljetDbManager, {
        user: tooljtDbUser,
        enableAggregates: true,
        statementTimeoutInSecs: statementTimeoutInSecs,
      });
    }

    await this.tooljetDbManager.query("NOTIFY pgrst, 'reload schema'");
  }
}
