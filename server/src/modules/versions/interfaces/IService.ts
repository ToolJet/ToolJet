import { PermissionSubject } from '@modules/app-permissions/types/view-as';
import { App } from '@entities/app.entity';
import { User } from '@entities/user.entity';
import { AppVersion } from '@entities/app_version.entity';
import { AppVersionUpdateDto } from '@dto/app-version-update.dto';
import { PromoteVersionDto, VersionCreateDto } from '../dto';

/**
 * Context interfaces for history capture hooks
 */
export interface VersionCreateContext {
  versionName: string;
  versionFromId: string;
}

export interface VersionUpdateContext {
  appVersionId: string;
  updateDto: AppVersionUpdateDto;
}

export interface VersionSettingsUpdateContext {
  appVersionId: string;
  updateDto: AppVersionUpdateDto;
}

export interface IVersionService {
  getAllVersions(
    app: App,
    branchId?: string,
    includeDefaultBranchVersions?: boolean
  ): Promise<{ versions: Array<AppVersion> }>;

  createVersion(app: App, user: User, versionCreateDto: VersionCreateDto): Promise<any>;

  deleteVersion(app: App, user: User): Promise<void>;

  getViewerLicenseTerms(organizationId: string): Promise<unknown>;
  // subject: who page, component and query permissions are checked for (View as); the requester
  // when absent. Only EE reads it.
  getVersion(app: App, user: User, mode?: string, subject?: PermissionSubject): Promise<any>;

  getVersionByStableIds(
    coRelationId: string,
    moduleReferenceId: string | undefined,
    user: User,
    mode?: string,
    branchId?: string,
    subject?: PermissionSubject
  ): Promise<any>;

  update(app: App, user: User, appVersionUpdateDto: AppVersionUpdateDto): Promise<void>;

  updateSettings(app: App, user: User, appVersionUpdateDto: AppVersionUpdateDto): Promise<void>;

  promoteVersion(app: App, user: User, promoteVersionDto: PromoteVersionDto): Promise<any>;
}
