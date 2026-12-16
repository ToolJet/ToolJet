import { InitModule } from '@modules/app/decorators/init-module';
import { AppsService } from './service';
import { MODULES } from '@modules/app/constants/modules';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';
import {
  Body,
  ClassSerializerInterceptor,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Inject,
  Optional,
  Param,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { AppCountGuard } from '@modules/licensing/guards/app.guard';
import { User } from '@modules/app/decorators/user.decorator';
import { User as UserEntity } from '@entities/user.entity';
import { AppCreateDto, AppListDto, AppUpdateDto, VersionReleaseDto } from './dto';
import { MenuAppsResponseDto } from './dto/menu-apps';
import { FeatureAbilityGuard } from './ability/guard';
import { InitFeature } from '@modules/app/decorators/init-feature.decorator';
import { FEATURE_KEY } from './constants';
import { AbilityDecorator as Ability, AppAbility } from '@modules/app/decorators/ability.decorator';
import { AppDecorator as App } from '@modules/app/decorators/app.decorator';
import { App as AppEntity } from '@entities/app.entity';
import { skipAppEditingVersionHydration } from './subscribers/apps.subscriber';
import { AppAuthGuard } from './guards/app-auth.guard';
import { ValidAppGuard } from './guards/valid-app.guard';
import { ValidatePublicAppGuard } from './guards/validate-public-app.guard';
import { PublicAppViewer, PublicAppViewerGuard } from '@modules/apps/guards/public-app-viewer.guard';
import { PrivateAppAuthGuard } from './guards/private-app-auth.guard';
import { MenuAppsViewerGuard } from './guards/menu-apps-viewer.guard';
import { IAppsController } from './interfaces/IController';
import { AiCookies } from '@modules/auth/decorators/ai-cookie.decorator';
import { Response } from 'express';
import { isHttpsEnabled, getCookieDomain } from '@helpers/utils.helper';
import { CodeModeSourceService } from '@modules/code-mode-source/service';

// Setting current_version_id releases a version, so the generic update routes need the release permission
// the dedicated release route needs - update alone must not be enough.
const assertMayRelease = (ability: AppAbility | undefined, appUpdateDto: AppUpdateDto) => {
  if (appUpdateDto.current_version_id !== undefined && !ability?.can(FEATURE_KEY.RELEASE, AppEntity)) {
    throw new ForbiddenException('You do not have permission to release this app');
  }
};

@InitModule(MODULES.APP)
@Controller('apps')
export class AppsController implements IAppsController {
  // Property injection, so edition subclasses keep their constructors. Hooks for the build mode and release checks.
  @Optional() @Inject(CodeModeSourceService) protected readonly codeModeSourceService?: CodeModeSourceService;

  constructor(protected readonly appsService: AppsService) {}

  @InitFeature(FEATURE_KEY.CREATE)
  @UseGuards(JwtAuthGuard, AppCountGuard, FeatureAbilityGuard)
  @Post()
  create(
    @User() user: UserEntity,
    @Body() appCreateDto: AppCreateDto,
    @Res({ passthrough: true }) response: Response,
    @AiCookies() cookies: Record<string, any>
  ) {
    // clear ai cookies
    // FIXME: can move this to service or middlewares
    const cookieDomain = getCookieDomain();
    const clearOptions = {
      secure: isHttpsEnabled(),
      httpOnly: true,
      sameSite: 'lax' as const,
      // Must match the domain used when setting, otherwise clearCookie has no effect
      ...(cookieDomain && { domain: cookieDomain }),
    };
    if (cookies.tj_ai_prompt) {
      response.clearCookie('tj_ai_prompt', clearOptions);
    }
    if (cookies.tj_template_id) {
      response.clearCookie('tj_template_id', clearOptions);
    }

    const hooks = this.codeModeSourceService ?? new CodeModeSourceService();
    return hooks.createApp(user, appCreateDto.buildMode, () => this.appsService.create(user, appCreateDto));
  }

  @InitFeature(FEATURE_KEY.GET_APP_AUTHENTICATION_CONFIG)
  @Get('app-authentication-config/:slug')
  getAppAuthenticationConfig(@Param('slug') slug: string) {
    return this.appsService.getAppAuthenticationConfig(slug);
  }

  @InitFeature(FEATURE_KEY.GET_RESTRICTED_ACCESS_INFO)
  @UseGuards(JwtAuthGuard)
  @Get('restricted-access-info/:slug')
  getRestrictedAccessInfo(@Param('slug') slug: string, @User() user: UserEntity) {
    return this.appsService.getRestrictedAccessInfo(slug, user);
  }

  @InitFeature(FEATURE_KEY.VALIDATE_PRIVATE_APP_ACCESS)
  @UseGuards(PrivateAppAuthGuard, FeatureAbilityGuard)
  @Get('validate-private-app-access/:slug')
  validatePrivateAppAccess(
    @Query('access_type') accessType: string,
    @Query('version_name') versionName: string,
    @Query('environment_name') environmentName: string,
    @Query('version_id') versionId: string,
    @Query('environment_id') envId: string,
    @Ability() ability: AppAbility,
    @App() app: AppEntity,
    @User() user: UserEntity,
    // PrivateAppAuthGuard path — not the JWT strategy — so user.branchId isn't populated; read the query param directly.
    @Query('branch_id') branchId?: string
  ) {
    return this.appsService.validatePrivateAppAccess(app, ability, user, {
      accessType,
      versionName,
      environmentName,
      versionId,
      envId,
      branchId,
    });
  }

  @InitFeature(FEATURE_KEY.VALIDATE_RELEASED_APP_ACCESS)
  @UseGuards(AppAuthGuard, ValidatePublicAppGuard, FeatureAbilityGuard, PublicAppViewerGuard)
  @Get('validate-released-app-access/:slug')
  validateReleasedAppAccess(
    @Ability() ability: AppAbility,
    @App() app: AppEntity,
    @User() user: UserEntity,
    @PublicAppViewer() publicAppViewer?: UserEntity
  ) {
    return this.appsService.validateReleasedApp(ability, app, user, publicAppViewer);
  }

  @InitFeature(FEATURE_KEY.UPDATE)
  @UseGuards(JwtAuthGuard, ValidAppGuard, FeatureAbilityGuard)
  @Put(':id')
  update(
    @User() user: UserEntity,
    @App() app: AppEntity,
    @Body('app') appUpdateDto: AppUpdateDto,
    @Ability() ability?: AppAbility
  ) {
    assertMayRelease(ability, appUpdateDto);
    if (!appUpdateDto.branch_id && user.branchId) appUpdateDto.branch_id = user.branchId;
    return this.appsService.update(app, appUpdateDto, user);
  }

  @InitFeature(FEATURE_KEY.APP_PUBLIC_UPDATE)
  @UseGuards(JwtAuthGuard, ValidAppGuard, FeatureAbilityGuard)
  @Put(':id/public')
  updatePublic(
    @User() user: UserEntity,
    @App() app: AppEntity,
    @Body('app') appUpdateDto: AppUpdateDto,
    @Ability() ability?: AppAbility
  ) {
    assertMayRelease(ability, appUpdateDto);
    if (!appUpdateDto.branch_id && user.branchId) appUpdateDto.branch_id = user.branchId;
    return this.appsService.update(app, appUpdateDto, user);
  }

  @InitFeature(FEATURE_KEY.DELETE)
  @UseGuards(JwtAuthGuard, ValidAppGuard, FeatureAbilityGuard)
  @Delete(':id')
  delete(@User() user: UserEntity, @App() app: AppEntity) {
    return this.appsService.delete(app, user);
  }

  @InitFeature(FEATURE_KEY.GET)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Get()
  index(@User() user: UserEntity, @Query() query: any) {
    // Raw query param (not user.branchId): getAllApps -> resolveDashboardBranchId fills the
    // org's default branch when none is supplied. A default-filled user.branchId would break
    // non-git listing.
    const AppListDto: AppListDto = {
      page: query.page,
      folderId: query.folder,
      searchKey: query.searchKey || '',
      type: query.type ?? 'front-end',
      branchId: query.branch_id,
      context: query.context,
    };
    return this.appsService.getAllApps(user, AppListDto, query.all === 'true');
  }

  @InitFeature(FEATURE_KEY.GET)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Get('/addable')
  indexAddable(@User() user: UserEntity, @Query('branch_id') branchId?: string) {
    return this.appsService.getAllApps(
      user,
      {
        page: '1',
        folderId: null,
        searchKey: '',
        type: 'front-end',
        branchId,
      },
      true
    );
  }

  // Declared before `:id` so the literal path is matched first.
  @InitFeature(FEATURE_KEY.GET)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @UseInterceptors(ClassSerializerInterceptor)
  @Get('/menu-apps')
  async indexMenuApps(@User() user: UserEntity): Promise<MenuAppsResponseDto> {
    return plainToInstance(MenuAppsResponseDto, await this.appsService.getMenuApps(user));
  }

  // The page menu at a released app's own link. The app's slug decides the workspace: a signed-in
  // member gets the same list as above, anyone else the workspace's public released apps.
  @InitFeature(FEATURE_KEY.GET)
  @UseGuards(MenuAppsViewerGuard)
  @UseInterceptors(ClassSerializerInterceptor)
  @Get('/menu-apps/:slug')
  async indexMenuAppsForApp(@App() app: AppEntity, @User() user?: UserEntity): Promise<MenuAppsResponseDto> {
    const result = user ? await this.appsService.getMenuApps(user) : await this.appsService.getPublicMenuApps(app);
    return plainToInstance(MenuAppsResponseDto, result);
  }

  @InitFeature(FEATURE_KEY.UPDATE_ICON)
  @UseGuards(JwtAuthGuard, ValidAppGuard, FeatureAbilityGuard)
  @Put(':id/icons')
  async updateIcon(@User() user: UserEntity, @App() app: AppEntity, @Body('icon') icon: string) {
    const appUpdateDto = new AppUpdateDto();
    appUpdateDto.icon = icon;
    if (user.branchId) appUpdateDto.branch_id = user.branchId;
    await this.appsService.update(app, appUpdateDto, user);
    return;
  }

  @InitFeature(FEATURE_KEY.UPDATE)
  @UseGuards(JwtAuthGuard, ValidAppGuard, FeatureAbilityGuard)
  @Get(':id/tables')
  async tables(@User() user: UserEntity, @App() app: AppEntity) {
    const result = await this.appsService.findTooljetDbTables(app.id);
    return { tables: result };
  }

  @InitFeature(FEATURE_KEY.GET_ONE)
  @UseGuards(JwtAuthGuard, ValidAppGuard, FeatureAbilityGuard)
  @Get(':id')
  show(@User() user: UserEntity, @App() app: AppEntity) {
    return skipAppEditingVersionHydration.run(true, () => this.appsService.getOne(app, user, user.branchId));
  }

  @InitFeature(FEATURE_KEY.GET_BY_SLUG)
  // This guard will allow access for unauthenticated user if the app is public
  @UseGuards(AppAuthGuard, ValidAppGuard, FeatureAbilityGuard)
  @Get('slugs/:slug')
  appFromSlug(@User() user: UserEntity, @App() app: AppEntity) {
    return this.appsService.getBySlug(app, user);
  }

  @InitFeature(FEATURE_KEY.RELEASE)
  @UseGuards(JwtAuthGuard, ValidAppGuard, FeatureAbilityGuard)
  @Put(':id/release')
  async releaseVersion(@User() user: UserEntity, @App() app: AppEntity, @Body() versionReleaseDto: VersionReleaseDto) {
    await this.codeModeSourceService?.assertReleasable(app, versionReleaseDto.versionToBeReleased);
    return this.appsService.release(app, user, versionReleaseDto);
  }
}
