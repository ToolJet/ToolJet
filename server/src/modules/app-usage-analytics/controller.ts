import {
  ClassSerializerInterceptor,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { InitModule } from '@modules/app/decorators/init-module';
import { InitFeature } from '@modules/app/decorators/init-feature.decorator';
import { MODULES } from '@modules/app/constants/modules';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';
import { User } from '@modules/app/decorators/user.decorator';
import { User as UserEntity } from '@entities/user.entity';
import { FEATURE_KEY } from './constants';
import { FeatureAbilityGuard } from './ability/guard';
import { AppUsageAnalyticsService } from './service';
import { WorkflowRunsAnalyticsService } from './workflow-runs.service';
import {
  ActiveUsersSeriesResponseDto,
  AnalyticsRangeQueryDto,
  AnalyticsSeriesQueryDto,
  AnalyticsStatusResponseDto,
  AppSummaryResponseDto,
  AppUsersQueryDto,
  AppUsersResponseDto,
  RunSeriesResponseDto,
  WorkflowSummaryResponseDto,
  WorkflowsListQueryDto,
  WorkflowsListResponseDto,
  WorkflowsSummaryResponseDto,
  WorkspaceAppsQueryDto,
  WorkspaceAppsResponseDto,
  WorkspaceSummaryResponseDto,
} from './dto';

@Controller('analytics')
@InitModule(MODULES.APP_USAGE_ANALYTICS)
@UseGuards(JwtAuthGuard, FeatureAbilityGuard)
@UseInterceptors(ClassSerializerInterceptor)
export class AppUsageAnalyticsController {
  constructor(
    protected readonly analyticsService: AppUsageAnalyticsService,
    protected readonly workflowRunsService: WorkflowRunsAnalyticsService
  ) {}

  @Get('status')
  @InitFeature(FEATURE_KEY.GET_STATUS)
  async getStatus(@User() user: UserEntity): Promise<AnalyticsStatusResponseDto> {
    return plainToInstance(AnalyticsStatusResponseDto, await this.analyticsService.getStatus(user.organizationId));
  }

  @Get('workspace/summary')
  @InitFeature(FEATURE_KEY.GET_WORKSPACE_SUMMARY)
  async getWorkspaceSummary(
    @User() user: UserEntity,
    @Query() query: AnalyticsRangeQueryDto
  ): Promise<WorkspaceSummaryResponseDto> {
    return plainToInstance(
      WorkspaceSummaryResponseDto,
      await this.analyticsService.getWorkspaceSummary(user.organizationId, query)
    );
  }

  @Get('workspace/active-users')
  @InitFeature(FEATURE_KEY.GET_WORKSPACE_ACTIVE_USERS)
  async getWorkspaceActiveUsers(
    @User() user: UserEntity,
    @Query() query: AnalyticsSeriesQueryDto
  ): Promise<ActiveUsersSeriesResponseDto> {
    return plainToInstance(
      ActiveUsersSeriesResponseDto,
      await this.analyticsService.getWorkspaceActiveUsers(user.organizationId, query)
    );
  }

  @Get('workspace/apps')
  @InitFeature(FEATURE_KEY.GET_WORKSPACE_APPS)
  async getWorkspaceApps(
    @User() user: UserEntity,
    @Query() query: WorkspaceAppsQueryDto
  ): Promise<WorkspaceAppsResponseDto> {
    return plainToInstance(
      WorkspaceAppsResponseDto,
      await this.analyticsService.getWorkspaceApps(user.organizationId, query)
    );
  }

  @Get('apps/:appId/summary')
  @InitFeature(FEATURE_KEY.GET_APP_SUMMARY)
  async getAppSummary(
    @User() user: UserEntity,
    @Param('appId', ParseUUIDPipe) appId: string,
    @Query() query: AnalyticsRangeQueryDto
  ): Promise<AppSummaryResponseDto> {
    return plainToInstance(
      AppSummaryResponseDto,
      await this.analyticsService.getAppSummary(user.organizationId, appId, query)
    );
  }

  @Get('apps/:appId/active-users')
  @InitFeature(FEATURE_KEY.GET_APP_ACTIVE_USERS)
  async getAppActiveUsers(
    @User() user: UserEntity,
    @Param('appId', ParseUUIDPipe) appId: string,
    @Query() query: AnalyticsSeriesQueryDto
  ): Promise<ActiveUsersSeriesResponseDto> {
    return plainToInstance(
      ActiveUsersSeriesResponseDto,
      await this.analyticsService.getAppActiveUsers(user.organizationId, appId, query)
    );
  }

  @Get('apps/:appId/users')
  @InitFeature(FEATURE_KEY.GET_APP_USERS)
  async getAppUsers(
    @User() user: UserEntity,
    @Param('appId', ParseUUIDPipe) appId: string,
    @Query() query: AppUsersQueryDto
  ): Promise<AppUsersResponseDto> {
    return plainToInstance(
      AppUsersResponseDto,
      await this.analyticsService.getAppUsers(user.organizationId, appId, query)
    );
  }

  @Get('workflows/summary')
  @InitFeature(FEATURE_KEY.GET_WORKFLOWS_SUMMARY)
  async getWorkflowsSummary(
    @User() user: UserEntity,
    @Query() query: AnalyticsRangeQueryDto
  ): Promise<WorkflowsSummaryResponseDto> {
    return plainToInstance(
      WorkflowsSummaryResponseDto,
      await this.workflowRunsService.getSummary(user.organizationId, query)
    );
  }

  @Get('workflows/runs')
  @InitFeature(FEATURE_KEY.GET_WORKFLOWS_RUNS)
  async getWorkflowsRuns(
    @User() user: UserEntity,
    @Query() query: AnalyticsSeriesQueryDto
  ): Promise<RunSeriesResponseDto> {
    return plainToInstance(RunSeriesResponseDto, await this.workflowRunsService.getRuns(user.organizationId, query));
  }

  @Get('workflows/list')
  @InitFeature(FEATURE_KEY.GET_WORKFLOWS_LIST)
  async getWorkflowsList(
    @User() user: UserEntity,
    @Query() query: WorkflowsListQueryDto
  ): Promise<WorkflowsListResponseDto> {
    return plainToInstance(
      WorkflowsListResponseDto,
      await this.workflowRunsService.getWorkflows(user.organizationId, query)
    );
  }

  @Get('workflows/:workflowId/summary')
  @InitFeature(FEATURE_KEY.GET_WORKFLOW_SUMMARY)
  async getWorkflowSummary(
    @User() user: UserEntity,
    @Param('workflowId', ParseUUIDPipe) workflowId: string,
    @Query() query: AnalyticsRangeQueryDto
  ): Promise<WorkflowSummaryResponseDto> {
    return plainToInstance(
      WorkflowSummaryResponseDto,
      await this.workflowRunsService.getWorkflowSummary(user.organizationId, workflowId, query)
    );
  }

  @Get('workflows/:workflowId/runs')
  @InitFeature(FEATURE_KEY.GET_WORKFLOW_RUNS)
  async getWorkflowRuns(
    @User() user: UserEntity,
    @Param('workflowId', ParseUUIDPipe) workflowId: string,
    @Query() query: AnalyticsSeriesQueryDto
  ): Promise<RunSeriesResponseDto> {
    return plainToInstance(
      RunSeriesResponseDto,
      await this.workflowRunsService.getWorkflowRuns(user.organizationId, workflowId, query)
    );
  }
}
