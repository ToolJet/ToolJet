import { Body, Controller, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { Request, Response } from 'express';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';
import { User, UserEntity } from '@modules/app/decorators/user.decorator';
import { DataSource, DataSourceEntity } from '@modules/app/decorators/data-source.decorator';
import { App } from 'src/entities/app.entity';
import { InitModule } from '@modules/app/decorators/init-module';
import { MODULES } from '@modules/app/constants/modules';
import { InitFeature } from '@modules/app/decorators/init-feature.decorator';
import { AbilityDecorator as Ability } from '@modules/app/decorators/ability.decorator';
import { AppAbility } from '@modules/casl/casl-ability.factory';
import { AppDecorator } from '@modules/app/decorators/app.decorator';
import { FEATURE_KEY } from '../constants';
import { StreamDataQueryDto } from '../dto';
import { AppScopedThrottlerGuard } from '../throttler/app-scoped-throttler.guard';
import { ValidateQueryAppGuard } from '../guards/validate-query-app.guard';
import { ValidateQuerySourceGuard } from '../guards/validate-query-source.guard';
import { QueryAuthGuard } from '../guards/query-auth.guard';
import { FeatureAbilityGuard as AppFeatureAbilityGuard } from '../ability/app/guard';
import { FeatureAbilityGuard as DataSourceFeatureAbilityGuard } from '../ability/data-source/guard';
import { QueryStreamService } from './query-stream.service';

/**
 * Live (streaming) query runs. The routes mirror the two run routes (same guards, same feature keys), so abilities,
 * public-app handling and the audit-log key are exactly those of a run. Responses are text/event-stream.
 *
 * Errors thrown before the first write (403/400/429) go through Nest's exception filter as JSON: with @Res() Nest
 * still handles a throw while nothing has been written, and stream() writes nothing before its last check.
 */
@Controller('data-queries')
@InitModule(MODULES.DATA_QUERY)
export class QueryStreamController {
  constructor(protected readonly queryStreamService: QueryStreamService) {}

  @InitFeature(FEATURE_KEY.RUN_EDITOR)
  @UseGuards(
    JwtAuthGuard,
    ValidateQueryAppGuard,
    AppFeatureAbilityGuard,
    ValidateQuerySourceGuard,
    DataSourceFeatureAbilityGuard,
    AppScopedThrottlerGuard
  )
  @Post(':id/versions/:versionId/stream/:environmentId')
  async streamOnBuilder(
    @User() user: UserEntity,
    @AppDecorator() app: App,
    @Param('id') dataQueryId: string,
    @Param('environmentId') environmentId: string,
    @Body() body: StreamDataQueryDto,
    @Ability() ability: AppAbility,
    @DataSource() dataSource: DataSourceEntity,
    @Req() req: Request,
    @Res() res: Response,
    @Query('mode') mode?: string,
    @Ability('tj_app_ability') appAbility?: AppAbility
  ): Promise<void> {
    await this.queryStreamService.stream({
      user,
      app,
      dataQueryId,
      body,
      environmentId,
      mode,
      editor: { ability, dataSource, appAbility },
      req,
      res,
    });
  }

  @InitFeature(FEATURE_KEY.RUN_VIEWER)
  @UseGuards(QueryAuthGuard, AppFeatureAbilityGuard, AppScopedThrottlerGuard)
  @Post(':id/stream')
  async streamForApp(
    @User() user: UserEntity,
    @AppDecorator() app: App,
    @Param('id') dataQueryId: string,
    @Body() body: StreamDataQueryDto,
    @Req() req: Request,
    @Res() res: Response
  ): Promise<void> {
    await this.queryStreamService.stream({ user, app, dataQueryId, body, mode: 'view', req, res });
  }
}
