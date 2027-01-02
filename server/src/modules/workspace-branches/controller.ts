import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  UseInterceptors,
  ClassSerializerInterceptor,
  HttpCode,
  ParseUUIDPipe,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { JwtAuthGuard } from '../session/guards/jwt-auth.guard';
import { User } from '@modules/app/decorators/user.decorator';
import { WorkspaceBranchService } from './service';
import {
  CreateBranchDto,
  CreateBranchResponseDto,
  WorkspacePushDto,
  WorkspacePullDto,
  WorkspacePullResponseDto,
  PullAppDto,
  EnsureDraftDto,
  PullModuleDto,
  ResolveConflictsDto,
} from './dto';
import { IWorkspaceBranchController } from './interfaces/IController';
import { FEATURE_KEY } from './constants';
import { InitModule } from '@modules/app/decorators/init-module';
import { MODULES } from '@modules/app/constants/modules';
import { InitFeature } from '@modules/app/decorators/init-feature.decorator';
import { FeatureAbilityGuard } from './ability/guard';
import { IdempotencyInterceptor } from '@modules/idempotency/interceptor';
import { Attended } from '@modules/tooljet-db/interceptors/attended.interceptor';

@InitModule(MODULES.WORKSPACE_BRANCHES)
@Controller('workspace-branches')
export class WorkspaceBranchController implements IWorkspaceBranchController {
  constructor(protected workspaceBranchService: WorkspaceBranchService) {}

  @InitFeature(FEATURE_KEY.LIST_BRANCHES)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Get()
  async list(@User() user) {
    return this.workspaceBranchService.list(user.organizationId, user.id);
  }

  @InitFeature(FEATURE_KEY.CHECK_UPDATES)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Get('check-updates')
  async checkForUpdates(@User() user, @Query('branch') branch?: string) {
    return this.workspaceBranchService.checkForUpdates(user.organizationId, branch);
  }

  // Two-segment path, so it never collides with the single-segment GET routes above or below.
  @InitFeature(FEATURE_KEY.GET_UNCOMMITTED_STATUS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Get(':id/uncommitted-status')
  async getUncommittedStatus(@User() user, @Param('id', ParseUUIDPipe) branchId: string) {
    return this.workspaceBranchService.getUncommittedStatus(user.organizationId, branchId);
  }

  @InitFeature(FEATURE_KEY.GET_ENTITY_TAGS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Get('entity-tags')
  async getEntityTags(@User() user, @Query('coRelationId') coRelationId: string) {
    return this.workspaceBranchService.getEntityTags(user.organizationId, coRelationId);
  }

  @InitFeature(FEATURE_KEY.CREATE_BRANCH)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @UseInterceptors(IdempotencyInterceptor, ClassSerializerInterceptor)
  @Post()
  async create(@User() user, @Body() dto: CreateBranchDto): Promise<CreateBranchResponseDto> {
    const result = await this.workspaceBranchService.createBranch(user.organizationId, dto, user);
    return plainToInstance(CreateBranchResponseDto, result);
  }

  @InitFeature(FEATURE_KEY.SWITCH_BRANCH)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Put(':id/activate')
  async switchBranch(@User() user, @Param('id') branchId: string, @Body() body?: { appId?: string }) {
    return this.workspaceBranchService.switchBranch(user.organizationId, branchId, body?.appId, user.id);
  }

  @InitFeature(FEATURE_KEY.DELETE_BRANCH)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Delete(':id')
  async deleteBranch(@User() user, @Param('id') branchId: string) {
    return this.workspaceBranchService.deleteWorkspaceBranch(user.organizationId, branchId, user);
  }

  @InitFeature(FEATURE_KEY.PUSH_WORKSPACE)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Post('push')
  async pushWorkspace(@User() user, @Body() dto: WorkspacePushDto) {
    return this.workspaceBranchService.pushWorkspace(user.organizationId, dto, user);
  }

  @Attended()
  @InitFeature(FEATURE_KEY.PULL_WORKSPACE)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Post('pull')
  @UseInterceptors(ClassSerializerInterceptor)
  async pullWorkspace(@User() user, @Body() dto?: WorkspacePullDto): Promise<WorkspacePullResponseDto> {
    const result = await this.workspaceBranchService.pullWorkspace(
      user.organizationId,
      user,
      dto?.sourceBranch,
      dto?.branchId,
      { approvedTableDrops: dto?.approvedTableDrops }
    );
    return plainToInstance(WorkspacePullResponseDto, result);
  }

  @InitFeature(FEATURE_KEY.RESOLVE_CONFLICTS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Post('resolve-conflicts')
  async resolveConflicts(@User() user, @Body() dto: ResolveConflictsDto) {
    return this.workspaceBranchService.resolveConflicts(user.organizationId, dto.resolutions, dto.branchId);
  }

  @Attended()
  @InitFeature(FEATURE_KEY.PULL_APP)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Post('pull-app')
  async pullApp(@User() user, @Body() dto: PullAppDto) {
    return this.workspaceBranchService.pullApp(
      user.organizationId,
      user,
      dto.appId,
      dto.branchId,
      dto.tagSha,
      dto.tagName,
      dto.tagDescription
    );
  }

  @Attended()
  @InitFeature(FEATURE_KEY.PULL_MODULE)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Post('pull-module')
  async pullModule(@User() user, @Body() dto: PullModuleDto) {
    return this.workspaceBranchService.pullModule(
      user.organizationId,
      user,
      dto.moduleId,
      dto.branchId,
      dto.tagSha,
      dto.tagName,
      dto.tagDescription
    );
  }

  @InitFeature(FEATURE_KEY.ENSURE_DRAFT)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Post('ensure-draft')
  async ensureAppDraft(@User() user: any, @Body() dto: EnsureDraftDto) {
    return this.workspaceBranchService.ensureAppDraft(
      user.organizationId,
      dto.appId,
      dto.branchId,
      user,
      dto.tagSha,
      dto.tagName
    );
  }

  @InitFeature(FEATURE_KEY.LIST_REMOTE_BRANCHES)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Get('remote')
  async listRemoteBranches(@User() user) {
    return this.workspaceBranchService.listRemoteBranches(user.organizationId);
  }

  @InitFeature(FEATURE_KEY.FETCH_PULL_REQUESTS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Get('pull-requests')
  async getPullRequests(@User() user) {
    return this.workspaceBranchService.getPullRequests(user.organizationId);
  }

  // The branch's pull request and the review of each app on it. Also records a merge that skipped approval, for
  // workspaces without git webhooks.
  @InitFeature(FEATURE_KEY.BRANCH_REVIEW_STATUS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Get(':id/review-status')
  async getBranchReviewStatus(@User() user, @Param('id') branchId: string) {
    return this.workspaceBranchService.getBranchReviewStatus(user.organizationId, branchId);
  }

  // Posts ToolJet's approval status on the branch's pull request again, after an admin grants the access it lacked.
  // The caller reads review-status afterwards.
  @InitFeature(FEATURE_KEY.RETRY_REVIEW_STATUS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Post(':id/review-status/retry')
  @HttpCode(204)
  async retryReviewStatus(@User() user, @Param('id') branchId: string): Promise<void> {
    await this.workspaceBranchService.retryReviewStatus(user.organizationId, branchId);
  }
}
