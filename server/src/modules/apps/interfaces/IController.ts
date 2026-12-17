import { UserEntity } from '@modules/app/decorators/user.decorator';
import { AppCreateDto, AppUpdateDto, UpdateAppIconDto } from '../dto';
import { App as AppEntity } from '@entities/app.entity';
import { VersionReleaseDto } from '../dto';
import { AppAbility } from '@modules/app/decorators/ability.decorator';
import { Response } from 'express';

export interface IAppsController {
  create(user: UserEntity, appCreateDto: AppCreateDto, response: Response, cookies: Record<string, any>): Promise<any>;

  validatePrivateAppAccess(
    accessType: string,
    versionName: string,
    environmentName: string,
    versionId: string,
    envId: string,
    ability: AppAbility,
    app: AppEntity,
    user: UserEntity
  ): Promise<any>;

  validateReleasedAppAccess(ability: AppAbility, app: AppEntity, user?: UserEntity, publicAppViewer?: UserEntity): any;

  update(user: UserEntity, app: AppEntity, appUpdateDto: AppUpdateDto): Promise<any>;

  delete(user: UserEntity, app: AppEntity): Promise<any>;

  index(
    user: UserEntity,
    query: {
      page: number;
      folderId: string;
      searchKey: string;
      type: string;
    }
  ): Promise<any>;

  updateIcon(user: UserEntity, app: AppEntity, body: UpdateAppIconDto): Promise<void>;

  tables(user: UserEntity, app: AppEntity): Promise<{ tables: any[] }>;

  show(user: UserEntity, app: AppEntity, branchId?: string): Promise<any>;

  appFromSlug(user: UserEntity, app: AppEntity, res: Response): Promise<any>;

  releaseVersion(user: UserEntity, app: AppEntity, versionReleaseDto: VersionReleaseDto): Promise<any>;

  getAppAuthenticationConfig(slug: string): Promise<any>;

  getRestrictedAccessInfo(slug: string, user: UserEntity): Promise<any>;
}
