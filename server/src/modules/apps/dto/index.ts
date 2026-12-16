import { sanitizeInput } from '@helpers/utils.helper';
import { IsString, IsOptional, IsNotEmpty, MaxLength, IsBoolean, IsUUID, IsEnum, IsIn, Matches } from 'class-validator';
import { Exclude, Expose, Transform } from 'class-transformer';
import { applyDecorators } from '@nestjs/common';
import { APP_TYPES } from '../constants';

export const AppNameField = () =>
  applyDecorators(
    IsString(),
    Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)),
    IsNotEmpty({ message: 'App name should not be empty' }),
    MaxLength(100, { message: 'Maximum length has been reached.' }),
    // '/' and '\' are path separators when this app (or module) is serialized to
    // git; disallow both in names. See server/ee/git-sync AGENTS.md.
    Matches(/^[^/\\]*$/, { message: "Name should not contain '/' or '\\'" })
  );

export const AppSlugField = () =>
  applyDecorators(
    IsString(),
    Transform(({ value }) => sanitizeInput(value))
  );

export enum AppBuilderMode {
  AI = 'ai',
  VISUAL = 'visual',
}

export class AppCreateDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(100, { message: 'Maximum length has been reached.' })
  @Matches(/^[^/\\]*$/, { message: "Name should not contain '/' or '\\'" })
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(200, { message: 'Maximum length has been reached.' })
  icon?: string;

  @IsNotEmpty()
  @IsString()
  @IsEnum(APP_TYPES, { message: 'Invalid app type.' })
  type: string;

  @IsOptional()
  @IsString()
  prompt?: string;

  @IsOptional()
  @IsUUID()
  branchId?: string;

  /** How the app is built; default 'visual'. 'code' only where the edition supports it. */
  @IsOptional()
  @IsIn(['visual', 'code'], { message: 'buildMode must be visual or code.' })
  buildMode?: 'visual' | 'code';
}

export class AppUpdateDto {
  @IsString()
  @IsOptional()
  current_version_id: string;

  @IsString()
  @IsOptional()
  editingVersionId: string;

  @IsBoolean()
  @IsOptional()
  is_public: boolean;

  @IsBoolean()
  @IsOptional()
  is_maintenance_on: boolean;

  @IsBoolean()
  @IsOptional()
  workflow_enabled?: boolean;

  @IsOptional()
  @AppNameField()
  name: string;

  @IsOptional()
  @AppSlugField()
  slug: string;

  @IsString()
  @IsOptional()
  @Transform(({ value }) => sanitizeInput(value))
  icon: string;

  @IsString()
  @IsOptional()
  branch_id?: string;

  @IsOptional()
  @IsEnum(AppBuilderMode, { message: 'app_builder_mode must be either "ai" or "visual"' })
  app_builder_mode?: AppBuilderMode;
}

export class ValidateAppAccessDto {
  @IsString()
  @IsOptional()
  accessType?: string;

  @IsString()
  @IsOptional()
  versionName: string;

  @IsString()
  @IsOptional()
  environmentName: string;

  @IsString()
  @IsOptional()
  versionId: string;

  @IsString()
  @IsOptional()
  envId: string;

  @IsString()
  @IsOptional()
  branchId?: string;
}

@Exclude()
export class ValidateAppAccessResponseDto {
  @Expose()
  id: string;

  @Expose()
  slug: string;

  @Expose()
  type: string;

  @Expose()
  versionName: string;

  @Expose()
  environmentName: string;

  @Expose()
  environmentId: string;

  @Expose()
  versionId: string;

  @Expose()
  canEdit?: boolean;
}

export class AppListDto {
  @IsString()
  @IsOptional()
  page: string;

  @IsString()
  @IsOptional()
  folderId: string;

  @IsString()
  @IsOptional()
  searchKey: string;

  @IsString()
  @IsOptional()
  type: string;

  @IsOptional()
  @IsUUID()
  branchId?: string;

  @IsOptional()
  @IsIn(['picker'])
  context?: string;
}

@Exclude()
export class RestrictedAccessInfoDto {
  @Expose()
  appName: string;

  @Expose()
  folderName: string | null;
}

export class VersionReleaseDto {
  @IsNotEmpty()
  @IsUUID()
  @Transform(({ value }) => sanitizeInput(value))
  versionToBeReleased: string;

  // The released version the Release dialog showed ('' for none): a release by someone else since is refused
  // rather than silently replaced (release-baseline.ts). Absent, nothing is checked.
  @IsOptional()
  @IsString()
  expectedReleasedVersionId?: string;
}
