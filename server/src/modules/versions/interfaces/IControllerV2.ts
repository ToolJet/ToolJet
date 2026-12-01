import { PermissionSubject } from '@modules/app-permissions/types/view-as';
import { AppVersionUpdateDto } from '@dto/app-version-update.dto';
import { User as UserEntity } from '@entities/user.entity';
import { App as AppEntity } from '@entities/app.entity';
import { PromoteVersionDto } from '../dto';
import { Request, Response } from 'express';

export interface IVersionControllerV2 {
  getVersion(
    user: UserEntity,
    app: AppEntity,
    versionId: string,
    mode: string,
    req: Request,
    res: Response,
    subject: PermissionSubject
  ): Promise<any>;
  getModuleVersionByStableIds(
    user: UserEntity,
    coRelationId: string,
    res: Response,
    subject: PermissionSubject,
    ref?: string,
    mode?: string
  ): Promise<any>;
  updateVersion(user: UserEntity, app: AppEntity, appVersionUpdateDto: AppVersionUpdateDto): Promise<any>;
  updateGlobalSettings(user: UserEntity, app: AppEntity, appVersionUpdateDto: AppVersionUpdateDto): Promise<any>;
  promoteVersion(user: UserEntity, app: AppEntity, promoteVersionDto: PromoteVersionDto): Promise<any>;
}
