import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';
import { InitModule } from '@modules/app/decorators/init-module';
import { InitFeature } from '@modules/app/decorators/init-feature.decorator';
import { MODULES } from '@modules/app/constants/modules';
import { FEATURE_KEY } from './constants';
import { FeatureAbilityGuard } from './ability/guard';
import { User, UserEntity } from '@modules/app/decorators/user.decorator';
import { AppIdParamDto } from './dto/app-id-param.dto';
import { ResourceParamDto } from './dto/resource-param.dto';
import { WorkspaceContextService } from './service';

@InitModule(MODULES.WORKSPACE_CONTEXT)
@Controller('workspace-context')
@UseGuards(JwtAuthGuard, FeatureAbilityGuard)
export class WorkspaceContextController {
  constructor(private readonly workspaceContextService: WorkspaceContextService) {}

  @InitFeature(FEATURE_KEY.GET)
  @Get('apps/:appId')
  getApp(@Param() { appId }: AppIdParamDto, @User() user: UserEntity) {
    return this.workspaceContextService.fetchAppById(appId, user.organizationId);
  }

  @InitFeature(FEATURE_KEY.GET)
  @Get(':resource')
  get(@Param() { resource }: ResourceParamDto, @User() user: UserEntity) {
    return this.workspaceContextService.fetch(resource, user);
  }
}
