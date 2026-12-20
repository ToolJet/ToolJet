import { Body, Controller, Get, Param, Put, Query, Req, Res, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request, Response } from 'express';
import { VersionService } from './service';
import { InitModule } from '@modules/app/decorators/init-module';
import { MODULES } from '@modules/app/constants/modules';
import { InitFeature } from '@modules/app/decorators/init-feature.decorator';
import { FEATURE_KEY } from './constants';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';
import { ValidAppGuard } from '@modules/apps/guards/valid-app.guard';
import { FeatureAbilityGuard } from './ability/guard';
import { ValidModuleByCorrelationGuard } from './guards/valid-module-by-correlation.guard';
import { User as UserEntity } from '@entities/user.entity';
import { User } from '@modules/app/decorators/user.decorator';
import { App as AppEntity } from '@entities/app.entity';
import { AppDecorator as App } from '@modules/app/decorators/app.decorator';
import { AppVersionUpdateDto } from '@dto/app-version-update.dto';
import { PromoteVersionDto } from './dto';
import { IVersionControllerV2 } from './interfaces/IControllerV2';
import { GitDirtyFlagInterceptor } from '@modules/git-sync-configs/interceptors/git-dirty-flag.interceptor';
import { MarksAppVersionDirty } from '@modules/git-sync-configs/decorators/marks-git-dirty.decorator';
import { AppVersion, AppVersionStatus } from '@entities/app_version.entity';
import { getConnectionInstance } from '@helpers/database.helper';
import { getAppDataRevision } from '@modules/apps/app-data-revision';

// ETag for the released version: changes with the version row (e.g. promote) and everything the
// released-app cache key covers (getAppDataRevision). Other versions aren't tracked by the change
// stamps, so they aren't cached. Only view responses are cached: they are permission-filtered by who the caller is.
// An edit response depends on whether the caller can edit the app, which the stamps don't track. Null = no caching.
async function releasedVersionETag(
  app: AppEntity,
  versionId: string,
  mode: string | undefined,
  userId: string,
  getLicenseTerms: () => Promise<unknown>
): Promise<string | null> {
  if (versionId !== app.currentVersionId || mode !== 'view') return null;
  const manager = getConnectionInstance().manager;
  const version = await manager.findOne(AppVersion, {
    where: { id: versionId, appId: app.id },
    select: ['id', 'status', 'updatedAt'],
  });
  if (version?.status !== AppVersionStatus.PUBLISHED) return null;
  const revision = await getAppDataRevision(manager, app, { versionId, userId, licenseTerms: await getLicenseTerms() });
  if (!revision) return null;
  return `"v-${versionId}-${mode ?? ''}-${version.updatedAt.getTime()}-${revision}"`;
}

@InitModule(MODULES.VERSION)
@Controller({
  path: 'apps',
  version: '2',
})
export class VersionControllerV2 implements IVersionControllerV2 {
  constructor(protected readonly versionService: VersionService) {}

  @InitFeature(FEATURE_KEY.GET_ONE)
  @UseGuards(JwtAuthGuard, ValidModuleByCorrelationGuard, FeatureAbilityGuard)
  @Get('module/by-correlation/:coRelationId/version')
  getModuleVersionByStableIds(
    @User() user: UserEntity,
    @Param('coRelationId') coRelationId: string,
    @Query('ref') ref?: string,
    @Query('mode') mode?: string,
    // Sent by the released-app viewer only: an unpinned module then loads its released version.
    @Query('releasedOnly') releasedOnly?: string
  ) {
    // `ref` is the version's module_reference_id (uuid). Empty/missing → unpinned;
    // resolver returns the latest non-stub version on the consumer's branch, unless `releasedOnly`.
    return this.versionService.getVersionByStableIds(
      coRelationId,
      ref,
      user,
      mode,
      user.branchId,
      releasedOnly === 'true'
    );
  }

  @InitFeature(FEATURE_KEY.GET_ONE)
  @UseGuards(JwtAuthGuard, ValidAppGuard, FeatureAbilityGuard)
  @Get(':id/versions/:versionId')
  async getVersion(
    @User() user: UserEntity,
    @App() app: AppEntity,
    @Param('versionId') versionId: string,
    @Query('mode') mode: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response
  ) {
    // The released version is cached by the browser but revalidated on every load (no-cache), so
    // an unchanged version costs a 304 instead of rebuilding and downloading the payload.
    const etag = await releasedVersionETag(app, versionId, mode, user.id, () =>
      this.versionService.getViewerLicenseTerms(app.organizationId)
    );
    if (etag) {
      res.set({ 'Cache-Control': 'private, no-cache', ETag: etag });
      if (req.headers['if-none-match'] === etag) {
        res.status(304);
        return;
      }
    }

    return this.versionService.getVersion(app, user, mode);
  }

  @InitFeature(FEATURE_KEY.APP_VERSION_UPDATE)
  @UseGuards(JwtAuthGuard, ValidAppGuard, FeatureAbilityGuard)
  @UseInterceptors(GitDirtyFlagInterceptor)
  @MarksAppVersionDirty()
  @Put(':id/versions/:versionId')
  updateVersion(@User() user, @App() app: AppEntity, @Body() appVersionUpdateDto: AppVersionUpdateDto) {
    return this.versionService.update(app, user, appVersionUpdateDto);
  }

  @InitFeature(FEATURE_KEY.UPDATE_SETTINGS)
  @UseGuards(JwtAuthGuard, ValidAppGuard, FeatureAbilityGuard)
  @UseInterceptors(GitDirtyFlagInterceptor)
  @MarksAppVersionDirty()
  @Put([':id/versions/:versionId/global_settings', ':id/versions/:versionId/page_settings'])
  updateGlobalSettings(
    @User() user: UserEntity,
    @App() app: AppEntity,
    @Body() appVersionUpdateDto: AppVersionUpdateDto
  ) {
    return this.versionService.updateSettings(app, user, appVersionUpdateDto);
  }

  @InitFeature(FEATURE_KEY.PROMOTE)
  @UseGuards(JwtAuthGuard, ValidAppGuard, FeatureAbilityGuard)
  @Get(':id/versions/:versionId/promote/missing-tables')
  missingTablesForPromote(@User() user: UserEntity, @App() app: AppEntity) {
    return this.versionService.missingTablesForPromote(app, user);
  }

  @InitFeature(FEATURE_KEY.PROMOTE)
  @UseGuards(JwtAuthGuard, ValidAppGuard, FeatureAbilityGuard)
  @Put(':id/versions/:versionId/promote')
  promoteVersion(@User() user: UserEntity, @App() app: AppEntity, @Body() promoteVersionDto: PromoteVersionDto) {
    return this.versionService.promoteVersion(app, user, promoteVersionDto);
  }
}
