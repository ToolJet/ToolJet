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
  UseGuards,
} from '@nestjs/common';
import { InitModule } from '@modules/app/decorators/init-module';
import { InitFeature } from '@modules/app/decorators/init-feature.decorator';
import { MODULES } from '@modules/app/constants/modules';
import { FEATURE_KEY } from '@modules/workflows/constants';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';
import { FeatureAbilityGuard } from '../ability/app/guard';
import { User } from '@modules/app/decorators/user.decorator';
import { User as UserEntity } from '@entities/user.entity';
import {
  AgentSkillDto,
  AgentSkillListResponseDto,
  AgentSkillUsagesResponseDto,
  CreateAgentSkillDto,
  UpdateAgentSkillDto,
} from '@modules/workflows/dto/agent-skills.dto';

@Controller('agent-skills')
@InitModule(MODULES.WORKFLOWS)
export class AgentSkillsController {
  constructor() {}

  @InitFeature(FEATURE_KEY.AGENT_SKILLS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Get()
  async list(@User() user: UserEntity): Promise<AgentSkillListResponseDto> {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.AGENT_SKILLS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Get(':id/usages')
  async usages(@User() user: UserEntity, @Param('id', ParseUUIDPipe) id: string): Promise<AgentSkillUsagesResponseDto> {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.AGENT_SKILLS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Get(':id')
  async get(@User() user: UserEntity, @Param('id', ParseUUIDPipe) id: string): Promise<AgentSkillDto> {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.AGENT_SKILLS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Post()
  async create(@User() user: UserEntity, @Body() dto: CreateAgentSkillDto): Promise<AgentSkillDto> {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.AGENT_SKILLS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Patch(':id')
  async update(
    @User() user: UserEntity,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAgentSkillDto
  ): Promise<AgentSkillDto> {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.AGENT_SKILLS)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Delete(':id')
  @HttpCode(204)
  async remove(@User() user: UserEntity, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    throw new NotImplementedException();
  }
}
