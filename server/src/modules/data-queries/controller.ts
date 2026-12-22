import {
  Controller,
  Get,
  Param,
  Body,
  Post,
  Patch,
  Delete,
  UseGuards,
  Put,
  Res,
  Query,
  UseInterceptors,
} from '@nestjs/common';
import { StrictLibraryBody } from '@modules/query-library/guards/strict-library-body.guard';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';
import { AppScopedThrottlerGuard } from './throttler/app-scoped-throttler.guard';
import { DataQueriesService } from './service';
import { User, UserEntity } from '@modules/app/decorators/user.decorator';
import { DataSource, DataSourceEntity } from '@modules/app/decorators/data-source.decorator';
import { App } from 'src/entities/app.entity';
import { Response } from 'express';
import { InitModule } from '@modules/app/decorators/init-module';
import { MODULES } from '@modules/app/constants/modules';
import {
  AddToLibraryDto,
  CreateDataQueryDto,
  ListTablesDto,
  RunLibraryQueryDto,
  UpdateDataQueryDto,
  RunDataQueryDto,
  UpdateSourceDto,
  UpdatingReferencesOptionsDto,
} from './dto';
import { ValidateQueryAppGuard } from './guards/validate-query-app.guard';
import { InitFeature } from '@modules/app/decorators/init-feature.decorator';
import { FEATURE_KEY } from './constants';
import { FeatureAbilityGuard as AppFeatureAbilityGuard } from './ability/app/guard';
import { FeatureAbilityGuard as DataSourceFeatureAbilityGuard } from './ability/data-source/guard';
import { ValidateQuerySourceGuard } from './guards/validate-query-source.guard';
import { ValidateTargetDataSourceGuard } from './guards/validate-target-data-source.guard';
import { ValidateAppVersionGuard } from '@modules/versions/guards/validate-app-version.guard';
import { MutableAppVersionGuard } from '@modules/apps/guards/mutable-app-version.guard';
import { AbilityDecorator as Ability } from '@modules/app/decorators/ability.decorator';
import { AppAbility } from '@modules/casl/casl-ability.factory';
import { AppDecorator } from '@modules/app/decorators/app.decorator';
import { DataQuery } from '@entities/data_query.entity';
import { IDataQueriesController } from './interfaces/IController';
import { QueryAuthGuard } from './guards/query-auth.guard';
import { GitSyncQueryEditGuard } from './guards/git-sync-query-edit.guard';
import { GitDirtyFlagInterceptor } from '@modules/git-sync-configs/interceptors/git-dirty-flag.interceptor';
import { MarksAppVersionDirty } from '@modules/git-sync-configs/decorators/marks-git-dirty.decorator';
@Controller('data-queries')
@InitModule(MODULES.DATA_QUERY)
export class DataQueriesController implements IDataQueriesController {
  constructor(protected dataQueriesService: DataQueriesService) {}

  @InitFeature(FEATURE_KEY.GET)
  @UseGuards(JwtAuthGuard, ValidateAppVersionGuard, ValidateQueryAppGuard, AppFeatureAbilityGuard)
  @Get(':versionId')
  index(
    @User() user: UserEntity,
    @AppDecorator() app: App,
    @Param('versionId') versionId: string,
    @Query('mode') mode?: string
  ) {
    return this.dataQueriesService.getAll(user, app, versionId, mode);
  }

  @InitFeature(FEATURE_KEY.CREATE)
  @UseGuards(
    JwtAuthGuard,
    ValidateAppVersionGuard,
    ValidateQueryAppGuard,
    AppFeatureAbilityGuard,
    ValidateQuerySourceGuard,
    DataSourceFeatureAbilityGuard,
    GitSyncQueryEditGuard,
    MutableAppVersionGuard
  )
  @UseInterceptors(GitDirtyFlagInterceptor)
  @MarksAppVersionDirty()
  @Post('/data-sources/:dataSourceId/versions/:versionId')
  create(
    @User() user: UserEntity,
    @DataSource() dataSource: DataSourceEntity,
    @Param('versionId') versionId: string,
    @Body() dataQueryDto: CreateDataQueryDto
  ): Promise<object> {
    dataQueryDto.app_version_id = versionId;
    return this.dataQueriesService.create(user, dataSource, dataQueryDto);
  }

  @InitFeature(FEATURE_KEY.UPDATE_ONE)
  @UseGuards(
    JwtAuthGuard,
    ValidateQueryAppGuard,
    AppFeatureAbilityGuard,
    ValidateQuerySourceGuard,
    DataSourceFeatureAbilityGuard,
    GitSyncQueryEditGuard,
    MutableAppVersionGuard
  )
  @UseInterceptors(GitDirtyFlagInterceptor)
  @MarksAppVersionDirty()
  @Patch(':id/versions/:versionId')
  async updateDataQuery(
    @User() user: UserEntity,
    @AppDecorator() app: App,
    @Param('id') dataQueryId,
    @Param('versionId') versionId,
    @Body() updateDataQueryDto: UpdateDataQueryDto,
    @DataSource() dataSource?: DataSourceEntity
  ) {
    await this.dataQueriesService.update(user, versionId, dataQueryId, updateDataQueryDto, dataSource?.kind);
    return;
  }

  @InitFeature(FEATURE_KEY.UPDATE_ONE)
  @UseGuards(
    JwtAuthGuard,
    ValidateQueryAppGuard,
    AppFeatureAbilityGuard,
    ValidateQuerySourceGuard,
    DataSourceFeatureAbilityGuard,
    GitSyncQueryEditGuard,
    StrictLibraryBody(AddToLibraryDto)
  )
  @Post(':id/versions/:versionId/add-to-library')
  addToLibrary(
    @User() user: UserEntity,
    @AppDecorator() app: App,
    @Param('id') dataQueryId: string,
    @Param('versionId') versionId: string,
    @Body() dto: AddToLibraryDto
  ) {
    return this.dataQueriesService.addToLibrary(user, app, dataQueryId, versionId, dto);
  }

  @InitFeature(FEATURE_KEY.UPDATE)
  //* On Updating references, need update the options of multiple queries
  @UseGuards(
    JwtAuthGuard,
    ValidateAppVersionGuard,
    ValidateQueryAppGuard,
    AppFeatureAbilityGuard,
    MutableAppVersionGuard
  )
  @UseInterceptors(GitDirtyFlagInterceptor)
  @MarksAppVersionDirty()
  @Patch('versions/:versionId')
  async bulkUpdate(
    @User() user: UserEntity,
    @Param('versionId') versionId: string,
    @Body() updatingReferencesOptions: UpdatingReferencesOptionsDto
  ) {
    return await this.dataQueriesService.bulkUpdateQueryOptions(
      user,
      versionId,
      updatingReferencesOptions.data_queries_options
    );
  }

  @InitFeature(FEATURE_KEY.DELETE)
  @UseGuards(
    JwtAuthGuard,
    ValidateQueryAppGuard,
    AppFeatureAbilityGuard,
    ValidateQuerySourceGuard,
    DataSourceFeatureAbilityGuard,
    GitSyncQueryEditGuard,
    MutableAppVersionGuard
  )
  @UseInterceptors(GitDirtyFlagInterceptor)
  @MarksAppVersionDirty()
  @Delete(':id/versions/:versionId')
  async delete(@Param('id') dataQueryId, @Param('versionId') versionId) {
    await this.dataQueriesService.delete(dataQueryId, versionId);
    return;
  }

  @InitFeature(FEATURE_KEY.RUN_EDITOR)
  @UseGuards(
    JwtAuthGuard,
    ValidateQueryAppGuard,
    AppFeatureAbilityGuard,
    ValidateQuerySourceGuard,
    DataSourceFeatureAbilityGuard,
    AppScopedThrottlerGuard
  )
  @Post(':id/versions/:versionId/run/:environmentId')
  runQueryOnBuilder(
    @User() user: UserEntity,
    @AppDecorator() app: App,
    @Param('id') dataQueryId,
    @Param('environmentId') environmentId,
    @Body() updateDataQueryDto: RunDataQueryDto,
    @Ability() ability: AppAbility,
    @DataSource() dataSource: DataSourceEntity,
    @Res({ passthrough: true }) response: Response,
    @Query('mode') mode?: string,
    @Ability('tj_app_ability') appAbility?: AppAbility
  ) {
    return this.dataQueriesService.runQueryOnBuilder(
      user,
      dataQueryId,
      environmentId,
      updateDataQueryDto,
      ability,
      dataSource,
      response,
      mode,
      app,
      appAbility
    );
  }

  @InitFeature(FEATURE_KEY.RUN_VIEWER)
  @UseGuards(QueryAuthGuard, AppFeatureAbilityGuard, AppScopedThrottlerGuard)
  @Post(':id/run')
  async runQuery(
    @User() user: UserEntity,
    @AppDecorator() app: App,
    @Param('id') dataQueryId,
    @Body() updateDataQueryDto: RunDataQueryDto,
    @Res({ passthrough: true }) response: Response
  ) {
    return this.dataQueriesService.runQueryForApp(user, dataQueryId, updateDataQueryDto, response, app);
  }

  @InitFeature(FEATURE_KEY.RUN_VIEWER)
  @UseGuards(QueryAuthGuard, AppFeatureAbilityGuard, AppScopedThrottlerGuard)
  @Post(':id/library-definition')
  getLibraryDefinition(@User() user: UserEntity, @AppDecorator() app: App, @Param('id') dataQueryId: string) {
    return this.dataQueriesService.getLibraryDefinition(dataQueryId, app, user);
  }

  @InitFeature(FEATURE_KEY.RUN_VIEWER)
  @UseGuards(QueryAuthGuard, AppFeatureAbilityGuard, AppScopedThrottlerGuard, StrictLibraryBody(RunLibraryQueryDto))
  @Post(':id/run-library')
  runLibraryQuery(
    @User() user: UserEntity,
    @AppDecorator() app: App,
    @Param('id') dataQueryId: string,
    @Body() dto: RunLibraryQueryDto,
    @Res({ passthrough: true }) response: Response
  ) {
    return this.dataQueriesService.runLibraryQuery(user, dataQueryId, dto, response, app);
  }

  @InitFeature(FEATURE_KEY.LIST_TABLES)
  @UseGuards(JwtAuthGuard, ValidateQuerySourceGuard, DataSourceFeatureAbilityGuard)
  @Get(':dataSourceId/list-tables/:environmentId')
  async listTables(
    @User() user: UserEntity,
    @DataSource() dataSource: DataSourceEntity,
    @Param('environmentId') environmentId,
    @Query('branch_id') branchId?: string,
    @Query() listTablesOptions?: ListTablesDto
  ) {
    return this.dataQueriesService.listTablesForApp(user, dataSource, environmentId, branchId, listTablesOptions);
  }

  @InitFeature(FEATURE_KEY.PREVIEW)
  @UseGuards(
    JwtAuthGuard,
    ValidateQueryAppGuard,
    AppFeatureAbilityGuard,
    ValidateQuerySourceGuard,
    DataSourceFeatureAbilityGuard
  )
  @Post(':id/versions/:versionId/preview/:environmentId')
  async previewQuery(
    @User() user: UserEntity,
    @AppDecorator() app: App,
    @DataSource() dataSource: DataSourceEntity,
    @Body() updateDataQueryDto: UpdateDataQueryDto,
    @Param('environmentId') environmentId,
    @Res({ passthrough: true }) response: Response
  ) {
    const dataQuery: DataQuery = dataSource.dataQueries[0];

    const { options, query } = updateDataQueryDto;
    const dataQueryEntity = Object.assign(new DataQuery(), {
      ...dataQuery,
      ...query,
      dataSource,
      app,
    });

    const result = await this.dataQueriesService.preview(user, dataQueryEntity, environmentId, options, response, app);

    return result;
  }

  @InitFeature(FEATURE_KEY.UPDATE_DATA_SOURCE)
  @UseGuards(
    JwtAuthGuard,
    ValidateQueryAppGuard,
    AppFeatureAbilityGuard,
    ValidateQuerySourceGuard,
    DataSourceFeatureAbilityGuard,
    ValidateTargetDataSourceGuard
  )
  @UseInterceptors(GitDirtyFlagInterceptor)
  @MarksAppVersionDirty()
  @Put(':id/versions/:versionId/data-source')
  async changeQueryDataSource(
    @User() user: UserEntity,
    @DataSource() dataSource: DataSourceEntity,
    @Param('id') queryId,
    @Body() updateDataQueryDto: UpdateSourceDto
  ) {
    await this.dataQueriesService.changeQueryDataSource(user, queryId, dataSource, updateDataQueryDto.data_source_id);
    return;
  }
}
