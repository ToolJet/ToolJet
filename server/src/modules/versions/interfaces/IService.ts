import { App } from '@entities/app.entity';
import { User } from '@entities/user.entity';
import { AppVersion } from '@entities/app_version.entity';
import { AppVersionUpdateDto } from '@dto/app-version-update.dto';
import { PromoteVersionDto, VersionCreateDto } from '../dto';
import { LibraryPin } from '@modules/data-queries/library/library-query.util';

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
    includeDefaultBranchVersions?: boolean,
    includeAllBranchVersions?: boolean
  ): Promise<{ versions: Array<AppVersion> }>;

  createVersion(app: App, user: User, versionCreateDto: VersionCreateDto): Promise<any>;

  createOrEnqueueVersion(
    app: App,
    user: User,
    versionCreateDto: VersionCreateDto
  ): Promise<{ enqueued: boolean } & Record<string, unknown>>;

  deleteVersion(app: App, user: User): Promise<void>;

  getViewerLicenseTerms(organizationId: string): Promise<unknown>;
  getVersion(app: App, user: User, mode?: string): Promise<any>;

  getLibraryPins(app: App, versionId: string, user: User): Promise<{ pins: LibraryPin[] }>;

  getVersionByStableIds(
    coRelationId: string,
    moduleReferenceId: string | undefined,
    user: User,
    mode?: string,
    branchId?: string,
    releasedOnly?: boolean
  ): Promise<any>;

  update(app: App, user: User, appVersionUpdateDto: AppVersionUpdateDto): Promise<void>;

  updateSettings(app: App, user: User, appVersionUpdateDto: AppVersionUpdateDto): Promise<void>;

  promoteVersion(app: App, user: User, promoteVersionDto: PromoteVersionDto): Promise<any>;
}
