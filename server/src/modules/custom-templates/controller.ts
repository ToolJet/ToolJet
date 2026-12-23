import {
  Body,
  ClassSerializerInterceptor,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { User } from '@modules/app/decorators/user.decorator';
import { InitModule } from '@modules/app/decorators/init-module';
import { InitFeature } from '@modules/app/decorators/init-feature.decorator';
import { MODULES } from '@modules/app/constants/modules';
import { AppCountGuard } from '@modules/licensing/guards/app.guard';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';
import { FeatureAbilityGuard } from './ability/guard';
import { FEATURE_KEY } from './constants';
import {
  ApplyTemplateToAppDto,
  ApplyTemplateToAppResponseDto,
  TemplateApplyModeResponseDto,
  CreateAppFromCustomTemplateDto,
  CreateAppFromCustomTemplateResponseDto,
  CreateCustomTemplateDto,
  CustomTemplateDefaultNameQueryDto,
  CustomTemplateDefaultNameResponseDto,
  CustomTemplatePluginsResponseDto,
  CustomTemplateListResponseDto,
  CustomTemplateResponseDto,
  CustomTemplateWarningsResponseDto,
  UpdateCustomTemplateDto,
} from './dto';
import { CustomTemplateRow, CustomTemplatesService } from './service';

const toResponse = (row: CustomTemplateRow) => ({
  id: row.id,
  name: row.name,
  handle: row.handle,
  description: row.description,
  category: row.category,
  organization_id: row.organizationId,
  created_by: row.createdBy,
  created_by_name: row.createdByName,
  updated_by_name: row.updatedByName,
  source_app_id: row.sourceAppId,
  source_version_id: row.sourceVersionId,
  tooljet_version: row.tooljetVersion,
  metadata: row.metadata,
  thumbnail: row.thumbnail,
  can_manage: row.canManage,
  created_at: row.createdAt,
  updated_at: row.updatedAt,
});

@InitModule(MODULES.CUSTOM_TEMPLATES)
@Controller('custom_templates')
@UseGuards(JwtAuthGuard, FeatureAbilityGuard)
@UseInterceptors(ClassSerializerInterceptor)
export class CustomTemplatesController {
  constructor(protected readonly customTemplatesService: CustomTemplatesService) {}

  @InitFeature(FEATURE_KEY.LIST_CUSTOM_TEMPLATES)
  @Get()
  async index(@User() user): Promise<CustomTemplateListResponseDto> {
    const rows = await this.customTemplatesService.list(user);
    return plainToInstance(CustomTemplateListResponseDto, {
      custom_templates: rows.map((row) => plainToInstance(CustomTemplateResponseDto, toResponse(row))),
    });
  }

  @InitFeature(FEATURE_KEY.CREATE_CUSTOM_TEMPLATE)
  @Post()
  async create(@User() user, @Body() dto: CreateCustomTemplateDto): Promise<CustomTemplateWarningsResponseDto> {
    const { template, warnings } = await this.customTemplatesService.create(user, dto);
    return plainToInstance(CustomTemplateWarningsResponseDto, { ...toResponse(template), warnings });
  }

  @InitFeature(FEATURE_KEY.UPDATE_CUSTOM_TEMPLATE)
  @Put(':id')
  async update(
    @User() user,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCustomTemplateDto
  ): Promise<CustomTemplateWarningsResponseDto> {
    const { template, warnings } = await this.customTemplatesService.update(user, id, dto);
    return plainToInstance(CustomTemplateWarningsResponseDto, { ...toResponse(template), warnings });
  }

  @InitFeature(FEATURE_KEY.DELETE_CUSTOM_TEMPLATE)
  @Delete(':id')
  @HttpCode(204)
  async delete(@User() user, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.customTemplatesService.delete(user, id);
  }

  @InitFeature(FEATURE_KEY.GET_TEMPLATE_APPLY_MODE)
  @Get('apply-mode')
  async getApplyMode(@User() user): Promise<TemplateApplyModeResponseDto> {
    return plainToInstance(TemplateApplyModeResponseDto, {
      mode: await this.customTemplatesService.getApplyMode(user),
    });
  }

  @InitFeature(FEATURE_KEY.APPLY_TEMPLATE_TO_APP)
  @Post('apply')
  @HttpCode(200)
  async applyToApp(@User() user, @Body() dto: ApplyTemplateToAppDto): Promise<ApplyTemplateToAppResponseDto> {
    const result = await this.customTemplatesService.applyToApp(
      user,
      dto.template_id,
      dto.source,
      dto.app_id,
      dto.version_id,
      dto.confirm_replace === true
    );
    return plainToInstance(ApplyTemplateToAppResponseDto, {
      app_id: result.appId,
      version_id: result.versionId,
      mode: result.mode,
    });
  }

  @InitFeature(FEATURE_KEY.CREATE_APP_FROM_CUSTOM_TEMPLATE)
  @Post(':id/apps')
  @UseGuards(AppCountGuard)
  async createApp(
    @User() user,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateAppFromCustomTemplateDto
  ): Promise<CreateAppFromCustomTemplateResponseDto> {
    const created = await this.customTemplatesService.createApp(user, id, dto);
    return plainToInstance(CreateAppFromCustomTemplateResponseDto, created);
  }

  @InitFeature(FEATURE_KEY.GET_CUSTOM_TEMPLATE_DEFAULT_NAME)
  @Get(':id/default-name')
  async getDefaultName(
    @User() user,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: CustomTemplateDefaultNameQueryDto
  ): Promise<CustomTemplateDefaultNameResponseDto> {
    const name = await this.customTemplatesService.getDefaultAppName(user, id, query.branchId);
    return plainToInstance(CustomTemplateDefaultNameResponseDto, { name });
  }

  @InitFeature(FEATURE_KEY.LIST_CUSTOM_TEMPLATE_PLUGINS)
  @Get(':id/plugins')
  async getPlugins(@User() user, @Param('id', ParseUUIDPipe) id: string): Promise<CustomTemplatePluginsResponseDto> {
    const { pluginsToBeInstalled, pluginsListIdToDetailsMap } = await this.customTemplatesService.findDependentPlugins(
      user,
      id
    );
    return plainToInstance(CustomTemplatePluginsResponseDto, {
      plugins_to_be_installed: pluginsToBeInstalled,
      plugins_detail_by_id: pluginsListIdToDetailsMap,
    });
  }
}
