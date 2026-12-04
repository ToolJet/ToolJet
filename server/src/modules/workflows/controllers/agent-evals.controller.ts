import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotImplementedException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { InitModule } from '@modules/app/decorators/init-module';
import { InitFeature } from '@modules/app/decorators/init-feature.decorator';
import { MODULES } from '@modules/app/constants/modules';
import { FEATURE_KEY } from '@modules/workflows/constants';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';
import { FeatureAbilityGuard } from '../ability/app/guard';
import { User } from '@modules/app/decorators/user.decorator';
import { User as UserEntity } from '@entities/user.entity';
import { UserPermissionsDecorator } from '@modules/app/decorators/user-permission.decorator';
import { UserPermissions } from '@modules/ability/types';
import {
  AgentEvalCaseDto,
  AgentEvalModelSourcesDto,
  AgentEvalWorkflowAgentNodesDto,
  AgentEvalCaseListResponseDto,
  AgentEvalImportResponseDto,
  AgentEvalRunDto,
  AgentEvalRunListResponseDto,
  AgentEvalRunSummaryDto,
  AgentEvalSuiteDto,
  AgentEvalSuiteListResponseDto,
  AgentEvalTargetDto,
  CreateAgentEvalCaseDto,
  CreateAgentEvalSuiteDto,
  ImportAgentEvalCasesDto,
  StartAgentEvalRunDto,
  UpdateAgentEvalCaseDto,
  UpdateAgentEvalSuiteDto,
} from '@modules/workflows/dto/agent-evals.dto';

@Controller('agent-eval-suites')
@InitModule(MODULES.WORKFLOWS)
export class AgentEvalsController {
  constructor() {}

  @InitFeature(FEATURE_KEY.AGENT_EVALS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Get()
  async list(
    @User() user: UserEntity,
    @UserPermissionsDecorator() permissions: UserPermissions
  ): Promise<AgentEvalSuiteListResponseDto> {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.AGENT_EVALS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Post()
  async create(
    @User() user: UserEntity,
    @UserPermissionsDecorator() permissions: UserPermissions,
    @Body() dto: CreateAgentEvalSuiteDto
  ): Promise<AgentEvalSuiteDto> {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.AGENT_EVALS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Get('workflows/:workflowId/agent-nodes')
  async workflowAgentNodes(
    @User() user: UserEntity,
    @UserPermissionsDecorator() permissions: UserPermissions,
    @Param('workflowId', ParseUUIDPipe) workflowId: string
  ): Promise<AgentEvalWorkflowAgentNodesDto> {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.AGENT_EVALS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Get('model-sources')
  async modelSources(
    @User() user: UserEntity,
    @UserPermissionsDecorator() permissions: UserPermissions
  ): Promise<AgentEvalModelSourcesDto> {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.AGENT_EVALS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Get(':id/target')
  async target(
    @User() user: UserEntity,
    @UserPermissionsDecorator() permissions: UserPermissions,
    @Param('id', ParseUUIDPipe) id: string
  ): Promise<AgentEvalTargetDto> {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.AGENT_EVALS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Get(':id/cases')
  async listCases(
    @User() user: UserEntity,
    @UserPermissionsDecorator() permissions: UserPermissions,
    @Param('id', ParseUUIDPipe) id: string
  ): Promise<AgentEvalCaseListResponseDto> {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.AGENT_EVALS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Post(':id/cases/import')
  async importCases(
    @User() user: UserEntity,
    @UserPermissionsDecorator() permissions: UserPermissions,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ImportAgentEvalCasesDto,
    @Res({ passthrough: true }) res: Response
  ): Promise<AgentEvalImportResponseDto> {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.AGENT_EVALS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Post(':id/cases')
  async createCase(
    @User() user: UserEntity,
    @UserPermissionsDecorator() permissions: UserPermissions,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateAgentEvalCaseDto
  ): Promise<AgentEvalCaseDto> {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.AGENT_EVALS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Patch(':id/cases/:caseId')
  async updateCase(
    @User() user: UserEntity,
    @UserPermissionsDecorator() permissions: UserPermissions,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @Body() dto: UpdateAgentEvalCaseDto
  ): Promise<AgentEvalCaseDto> {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.AGENT_EVALS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Delete(':id/cases/:caseId')
  @HttpCode(204)
  async removeCase(
    @User() user: UserEntity,
    @UserPermissionsDecorator() permissions: UserPermissions,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('caseId', ParseUUIDPipe) caseId: string
  ): Promise<void> {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.AGENT_EVALS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Post(':id/runs')
  async startRun(
    @User() user: UserEntity,
    @UserPermissionsDecorator() permissions: UserPermissions,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StartAgentEvalRunDto
  ): Promise<AgentEvalRunSummaryDto> {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.AGENT_EVALS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Get(':id/runs')
  async listRuns(
    @User() user: UserEntity,
    @UserPermissionsDecorator() permissions: UserPermissions,
    @Param('id', ParseUUIDPipe) id: string
  ): Promise<AgentEvalRunListResponseDto> {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.AGENT_EVALS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Get(':id/runs/:runId')
  async getRun(
    @User() user: UserEntity,
    @UserPermissionsDecorator() permissions: UserPermissions,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('runId', ParseUUIDPipe) runId: string
  ): Promise<AgentEvalRunDto> {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.AGENT_EVALS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Post(':id/runs/:runId/cancel')
  @HttpCode(200)
  async cancelRun(
    @User() user: UserEntity,
    @UserPermissionsDecorator() permissions: UserPermissions,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('runId', ParseUUIDPipe) runId: string
  ): Promise<AgentEvalRunSummaryDto> {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.AGENT_EVALS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Get(':id')
  async get(
    @User() user: UserEntity,
    @UserPermissionsDecorator() permissions: UserPermissions,
    @Param('id', ParseUUIDPipe) id: string
  ): Promise<AgentEvalSuiteDto> {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.AGENT_EVALS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Patch(':id')
  async update(
    @User() user: UserEntity,
    @UserPermissionsDecorator() permissions: UserPermissions,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAgentEvalSuiteDto
  ): Promise<AgentEvalSuiteDto> {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.AGENT_EVALS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Delete(':id')
  @HttpCode(204)
  async remove(
    @User() user: UserEntity,
    @UserPermissionsDecorator() permissions: UserPermissions,
    @Param('id', ParseUUIDPipe) id: string
  ): Promise<void> {
    throw new NotImplementedException();
  }
}
