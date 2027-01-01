import { AppCountGuard } from '@modules/licensing/guards/app.guard';
import {
  Controller,
  Post,
  UseGuards,
  Get,
  Body,
  Param,
  Query,
  UseInterceptors,
  ClassSerializerInterceptor,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { User } from '@modules/app/decorators/user.decorator';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';
import { TemplateAppManifests, TemplateCategories } from 'src/../templates';
import { TemplatesService } from './service';
import { InitModule } from '@modules/app/decorators/init-module';
import { MODULES } from '@modules/app/constants/modules';
import { InitFeature } from '@modules/app/decorators/init-feature.decorator';
import { FeatureAbilityGuard } from './ability/guard';
import { FEATURE_KEY } from './constants';
import { TemplateDefaultNameQueryDto, TemplateDefaultNameResponseDto, TemplateListResponseDto } from './dto';
import { TjdbBranchScope } from '@modules/tooljet-db/interceptors/tjdb-branch.interceptor';
import { Attended } from '@modules/tooljet-db/interceptors/attended.interceptor';

@InitModule(MODULES.TEMPLATES)
@Controller('library_apps')
@TjdbBranchScope('request')
export class TemplateAppsController {
  constructor(protected templatesService: TemplatesService) {}

  @Attended()
  @InitFeature(FEATURE_KEY.CREATE_LIBRARY_APP)
  @Post()
  @UseGuards(JwtAuthGuard, AppCountGuard, FeatureAbilityGuard)
  async create(
    @User() user,
    @Body('identifier') identifier,
    @Body('appName') appName,
    @Body('dependentPlugins') dependentPlugins,
    @Body('shouldAutoImportPlugin') shouldAutoImportPlugin
  ) {
    const newApp = await this.templatesService.perform(
      user,
      identifier,
      appName,
      dependentPlugins,
      shouldAutoImportPlugin
    );

    return newApp;
  }

  @Attended()
  @InitFeature(FEATURE_KEY.CREATE_SAMPLE_APP)
  @Get('sample-app')
  @UseGuards(JwtAuthGuard, AppCountGuard, FeatureAbilityGuard)
  async createSampleApp(@User() user) {
    return await this.templatesService.createSampleApp(user);
  }

  // Unused: onboarding no longer creates a sample app. Kept until the removal is confirmed.
  @Attended()
  @InitFeature(FEATURE_KEY.CREATE_SAMPLE_ONBOARD_APP)
  @Get('sample-onboard-app')
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  async createSampleOnboardApp(@User() user) {
    return await this.templatesService.createSampleOnboardApp(user);
  }

  @InitFeature(FEATURE_KEY.FETCH_TEMPLATES_LIST)
  @Get()
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(ClassSerializerInterceptor)
  async index(): Promise<TemplateListResponseDto> {
    return plainToInstance(TemplateListResponseDto, {
      template_app_manifests: TemplateAppManifests,
      categories: TemplateCategories,
    });
  }

  @InitFeature(FEATURE_KEY.GET_TEMPLATE_DEFAULT_NAME)
  @Get(':identifier/default-name')
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @UseInterceptors(ClassSerializerInterceptor)
  async getDefaultAppName(
    @User() user,
    @Param('identifier') identifier: string,
    @Query() query: TemplateDefaultNameQueryDto
  ): Promise<TemplateDefaultNameResponseDto> {
    const name = await this.templatesService.getDefaultAppName(user, identifier, query.branchId);
    return plainToInstance(TemplateDefaultNameResponseDto, { name });
  }

  @Get(':identifier/plugins')
  @UseGuards(JwtAuthGuard)
  async findDepedentPluginsFromTemplateDefinition(@Param('identifier') identifier) {
    const { pluginsToBeInstalled, pluginsListIdToDetailsMap } =
      await this.templatesService.findDepedentPluginsFromTemplateDefinition(identifier);
    return { plugins_to_be_installed: pluginsToBeInstalled, plugins_detail_by_id: pluginsListIdToDetailsMap };
  }
}
