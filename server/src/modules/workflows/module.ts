import { DynamicModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { RateLimitModule } from '@modules/rate-limit/module';
import { RedisThrottlerStorage } from '@modules/rate-limit/redis-throttler-storage';
import { webhookThrottlerOptions } from '@modules/rate-limit/webhook-throttler.options';
import { BullModule } from '@nestjs/bullmq';
import { BullBoardModule } from '@bull-board/nestjs';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TooljetDbModule } from '@modules/tooljet-db/module';
import { UserRepository } from '@modules/users/repositories/repository';
import { User } from '@entities/user.entity';
import { WorkflowExecutionNode } from '@entities/workflow_execution_node.entity';
import { WorkflowExecutionEdge } from '@entities/workflow_execution_edge.entity';
import { WorkflowExecution } from '@entities/workflow_execution.entity';
import { AppVersion } from '@entities/app_version.entity';
import { AppsRepository } from '@modules/apps/repository';
import { DataQueriesModule } from '@modules/data-queries/module';
import { EncryptionModule } from '@modules/encryption/module';
import { DataSourcesModule } from '@modules/data-sources/module';
import { AppEnvironmentsModule } from '@modules/app-environments/module';
import { OrganizationConstantModule } from '@modules/organization-constants/module';
import { DataQuery } from '@entities/data_query.entity';
import { DataQueryRepository } from '@modules/data-queries/repository';
import { OrganizationConstantRepository } from '@modules/organization-constants/repository';
import { AppsModule } from '@modules/apps/module';
import { GitSyncConfigsModule } from '@modules/git-sync-configs/module';
import { VersionRepository } from '@modules/versions/repository';
import { FoldersModule } from '@modules/folders/module';
import { FolderAppsModule } from '@modules/folder-apps/module';
import { ThemesModule } from '@modules/organization-themes/module';
import { AppsAbilityFactory } from '@modules/casl/abilities/apps-ability.factory';
import { WorkflowSchedule } from '@entities/workflow_schedule.entity';
import { AgentSkill } from '@entities/agent_skill.entity';
import { AgentEvalSuite } from '@entities/agent_eval_suite.entity';
import { AgentEvalCase } from '@entities/agent_eval_case.entity';
import { AgentEvalRun } from '@entities/agent_eval_run.entity';
import { AgentEvalResult } from '@entities/agent_eval_result.entity';
import { WorkflowBundle } from '@entities/workflow_bundle.entity';
import { App } from '@entities/app.entity';
import { AiModule } from '@modules/ai/module';
import { DataSourcesRepository } from '@modules/data-sources/repository';
import { AppPermissionsModule } from '@modules/app-permissions/module';
import { RolesRepository } from '@modules/roles/repository';
import { GroupPermissionsRepository } from '@modules/group-permissions/repository';
import { WorkflowAccessGuard } from './guards/workflow-access.guard';
import { SubModule } from '@modules/app/sub-module';
import { getTooljetEdition } from '@helpers/utils.helper';
import { TOOLJET_EDITIONS } from '@modules/app/constants';
import { UsersModule } from '@modules/users/module';
import { OrganizationGitSyncRepository } from '@modules/git-sync/repository';
import { AppHistoryModule } from '@modules/app-history/module';
import { WorkflowApprovalRequestRepository } from './repositories/workflow-approval-request.repository';
import { WorkflowExecutionRepository } from './repositories/workflow-execution.repository';
import { AGENT_EVALS_QUEUE, WORKFLOW_APPROVAL_TIMEOUT_QUEUE } from './constants';
import { ExecutionQuotaService } from './admission/execution-quota.service';
import { QueueDepthTracker } from './admission/queue-depth';
import { ConcurrencyLimiter } from './admission/concurrency-limiter';

const WORKFLOW_SCHEDULE_QUEUE = 'workflow-schedule-queue';
const WORKFLOW_EXECUTION_QUEUE = 'workflow-execution-queue';
import { OrganizationRepository } from '@modules/organizations/repository';
export class WorkflowsModule extends SubModule {
  static async register(configs?: { IS_GET_CONTEXT: boolean }, isMainImport?: boolean): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const {
      WorkflowExecutionsService,
      WorkflowExecutionsController,
      WorkflowSchedulesController,
      WorkflowWebhooksController,
      WorkflowWebhooksService,
      WorkflowsController,
      WorkflowSchedulesService,
      WorkflowSchedulerService,
      WorkflowScheduleProcessor,
      WorkflowExecutionProcessor,
      WorkflowExecutionQueueService,
      WorkflowTerminationRegistry,
      AppsActionsListener,
      FeatureAbilityFactory,
      WorkflowStreamService,
      ScheduleBootstrapService,
      NpmRegistryService,
      JavaScriptBundleGenerationService,
      BundleServiceFactory,
      AgentNodeService,
      WorkflowBundlesController,
      WorkflowVersionUtilService,
      PythonExecutorService,
      SecurityModeDetectorService,
      PythonBundleGenerationService,
      PyPiRegistryService,
      WorkflowApprovalsService,
      WorkflowApprovalsController,
      AgentSkillsService,
      AgentSkillsController,
      AgentEvalsService,
      AgentEvalsController,
      AgentEvalRunnerService,
      AgentEvalsProcessor,
      WorkflowApprovalTimeoutService,
      WorkflowApprovalTimeoutProcessor,
      ApprovalTimeoutBootstrapService,
      WaitResumeWatchdogService,
      SyncRunService,
    } = await this.getProviders(configs, 'workflows', [
      'services/workflow-executions.service',
      'controllers/workflow-executions.controller',
      'controllers/workflow-schedules.controller',
      'controllers/workflow-webhooks.controller',
      'services/workflow-webhooks.service',
      'controllers/workflows.controller',
      'services/workflow-schedules.service',
      'services/workflow-scheduler.service',
      'processors/workflow-schedule.processor',
      'processors/workflow-execution.processor',
      'services/workflow-execution-queue.service',
      'services/workflow-termination-registry',
      'listeners/app-actions.listener',
      'ability/app',
      'services/workflow-stream.service',
      'services/schedule-bootstrap.service',
      'services/npm-registry.service',
      'services/bundle-generation.service',
      'services/bundle-service.factory',
      'services/agent-node.service',
      'controllers/workflow-bundles.controller',
      'services/workflow-version.util.service',
      'services/python-executor.service',
      'services/security-mode-detector.service',
      'services/python-bundle-generation.service',
      'services/pypi-registry.service',
      'services/workflow-approvals.service',
      'controllers/workflow-approvals.controller',
      'services/agent-skills.service',
      'controllers/agent-skills.controller',
      'services/agent-evals.service',
      'controllers/agent-evals.controller',
      'services/agent-eval-runner.service',
      'processors/agent-evals.processor',
      'services/workflow-approval-timeout.service',
      'processors/workflow-approval-timeout.processor',
      'services/approval-timeout-bootstrap.service',
      'services/wait-resume-watchdog.service',
      'sync-runs/sync-run.service',
    ]);

    // Get apps related providers
    const { AppsService, PageService, EventsService, ComponentsService, PageHelperService } = await this.getProviders(
      configs,
      'apps',
      [
        'service',
        'services/page.service',
        'services/event.service',
        'services/component.service',
        'services/page.util.service',
      ]
    );

    const { OrganizationConstantsService } = await this.getProviders(configs, 'organization-constants', ['service']);

    return this.cacheModule(cacheKey, {
      module: WorkflowsModule,
      imports: [
        TypeOrmModule.forFeature([
          App,
          User,
          DataQuery,
          AppVersion,
          WorkflowSchedule,
          WorkflowExecution,
          WorkflowExecutionEdge,
          WorkflowExecutionNode,
          WorkflowBundle,
          AgentSkill,
          AgentEvalSuite,
          AgentEvalCase,
          AgentEvalRun,
          AgentEvalResult,
        ]),
        // Counted in Redis so the webhook limit holds across all server pods
        ThrottlerModule.forRootAsync({
          imports: [ConfigModule, RateLimitModule],
          inject: [ConfigService, RedisThrottlerStorage],
          useFactory: webhookThrottlerOptions,
        }),
        // RedisThrottlerStorage for RunRateLimitGuard
        RateLimitModule,
        // Register BullMQ queues for workflow scheduling and execution
        BullModule.registerQueue({
          name: WORKFLOW_SCHEDULE_QUEUE,
        }),
        BullModule.registerQueue({
          name: WORKFLOW_EXECUTION_QUEUE,
        }),
        BullModule.registerQueue({
          name: WORKFLOW_APPROVAL_TIMEOUT_QUEUE,
          // Fired timers are not kept; boot-time re-arm skips reminders that are already due.
          defaultJobOptions: { removeOnComplete: true, removeOnFail: 100 },
        }),
        BullModule.registerQueue({
          name: AGENT_EVALS_QUEUE,
          defaultJobOptions: { removeOnComplete: true, removeOnFail: 100 },
        }),
        // Register queues with Bull Board for dashboard visibility. AppModule only mounts the Bull
        // Board root outside Cloud, and forFeature can't resolve without it.
        ...(getTooljetEdition() !== TOOLJET_EDITIONS.Cloud
          ? [
              BullBoardModule.forFeature({
                name: WORKFLOW_SCHEDULE_QUEUE,
                adapter: BullMQAdapter,
              }),
              BullBoardModule.forFeature({
                name: WORKFLOW_EXECUTION_QUEUE,
                adapter: BullMQAdapter,
              }),
              BullBoardModule.forFeature({
                name: WORKFLOW_APPROVAL_TIMEOUT_QUEUE,
                adapter: BullMQAdapter,
              }),
              BullBoardModule.forFeature({
                name: AGENT_EVALS_QUEUE,
                adapter: BullMQAdapter,
              }),
            ]
          : []),
        await AppsModule.register(configs),
        await GitSyncConfigsModule.register(configs),
        await TooljetDbModule.register(configs),
        await DataQueriesModule.register(configs),
        await EncryptionModule.register(configs),
        await DataSourcesModule.register(configs),
        await AppEnvironmentsModule.register(configs),
        await OrganizationConstantModule.register(configs),
        await FoldersModule.register(configs),
        await FolderAppsModule.register(configs),
        await ThemesModule.register(configs),
        await AiModule.register(configs),
        await AppPermissionsModule.register(configs),
        await UsersModule.register(configs),
        await AppHistoryModule.register(configs),
      ],
      providers: [
        AppsAbilityFactory,
        AppsRepository,
        UserRepository,
        DataSourcesRepository,
        DataQueryRepository,
        DataSourcesRepository,
        OrganizationConstantRepository,
        VersionRepository,
        OrganizationGitSyncRepository,
        OrganizationRepository,
        AppsService,
        PageService,
        EventsService,
        WorkflowExecutionsService,
        WorkflowWebhooksService,
        OrganizationConstantsService,
        ComponentsService,
        PageHelperService,
        WorkflowSchedulesService,
        WorkflowSchedulerService,
        WorkflowExecutionQueueService,
        WorkflowTerminationRegistry,
        FeatureAbilityFactory,
        NpmRegistryService,
        JavaScriptBundleGenerationService,
        BundleServiceFactory,
        PythonExecutorService,
        SecurityModeDetectorService,
        PythonBundleGenerationService,
        PyPiRegistryService,
        AgentNodeService,
        WorkflowVersionUtilService,
        WorkflowAccessGuard,
        RolesRepository,
        GroupPermissionsRepository,
        WorkflowApprovalRequestRepository,
        WorkflowExecutionRepository,
        WorkflowApprovalsService,
        AgentSkillsService,
        AgentEvalsService,
        AgentEvalRunnerService,
        WorkflowApprovalTimeoutService,
        ExecutionQuotaService,
        QueueDepthTracker,
        ConcurrencyLimiter,
        SyncRunService,
        ...(isMainImport
          ? [
              WorkflowStreamService,
              AppsActionsListener,
              // Only register BullMQ processors and schedule bootstrap when WORKER=true
              // This allows running dedicated HTTP-only instances and worker instances
              ...(process.env.WORKER === 'true'
                ? [
                    WorkflowScheduleProcessor,
                    WorkflowExecutionProcessor,
                    ScheduleBootstrapService,
                    WorkflowApprovalTimeoutProcessor,
                    AgentEvalsProcessor,
                    ApprovalTimeoutBootstrapService,
                    WaitResumeWatchdogService,
                  ]
                : process.env.NODE_ENV === 'test'
                  ? // Sync runs wait for a worker (enqueue-and-wait), so tests run one in-process
                    [WorkflowExecutionProcessor]
                  : []),
            ]
          : []),
      ],
      controllers: [
        WorkflowsController,
        WorkflowExecutionsController,
        WorkflowWebhooksController,
        WorkflowSchedulesController,
        WorkflowBundlesController,
        WorkflowApprovalsController,
        AgentSkillsController,
        AgentEvalsController,
      ],
    });
  }
}
