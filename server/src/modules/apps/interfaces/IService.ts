import { EntityManager } from 'typeorm';
import { User } from '@entities/user.entity';
import { App } from '@entities/app.entity';
import { AppCreateDto, AppUpdateDto, AppListDto } from '../dto';
import { ValidateAppAccessDto, ValidateAppAccessResponseDto } from '../dto';
import { MenuAppsResponseDto } from '../dto/menu-apps';
import { AppAbility } from '@modules/casl/casl-ability.factory';

export interface IAppsService {
  create(user: User, appCreateDto: AppCreateDto, manager?: EntityManager): Promise<any>;
  validatePrivateAppAccess(
    app: App,
    ability: AppAbility,
    user: User,
    validateAppAccessDto: ValidateAppAccessDto
  ): Promise<ValidateAppAccessResponseDto>;
  validateReleasedApp(
    ability: any,
    app: App,
    user?: User,
    publicAppViewer?: User
  ): Promise<{ id: string; slug: string; currentVersionId: string; appDataRevision: string | null }>;
  update(app: App, appUpdateDto: AppUpdateDto, user: User, manager?: EntityManager): Promise<any>;
  delete(app: App, user: User, branchId?: string, manager?: EntityManager): Promise<void>;
  getAllApps(user: User, appListDto: AppListDto, isGetAll: boolean): Promise<any>;

  getMenuApps(user: User): Promise<MenuAppsResponseDto>;

  getPublicMenuApps(app: App): Promise<MenuAppsResponseDto>;
  findTooljetDbTables(appId: string): Promise<{ table_id: string }[]>;
  getOne(app: App, user: User, branchId?: string): Promise<any>;
  getBySlug(app: App, user: User): Promise<any>;
  getAppAuthenticationConfig(slug: string): Promise<any>;
  getRestrictedAccessInfo(slug: string, user: User): Promise<any>;
}
