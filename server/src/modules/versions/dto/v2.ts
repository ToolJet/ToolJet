import { Exclude, Expose, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { AppVersion, AppVersionStatus } from '@entities/app_version.entity';
import { PaginationV2ResponseDto } from '@modules/external-apis/dto';
import { VersionNameField } from '.';

export const VERSION_V2_STATUSES = ['draft', 'published', 'released'] as const;
export type VersionV2Status = (typeof VERSION_V2_STATUSES)[number];

export class CreateVersionV2Dto {
  @VersionNameField()
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsUUID()
  version_from_id: string;
}

export class UpdateVersionV2Dto {
  @IsOptional()
  @VersionNameField()
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}

export class PromoteVersionV2Dto {
  @IsOptional()
  @IsUUID()
  target_environment_id?: string;
}

export class ListVersionsV2QueryDto {
  @IsOptional()
  @IsIn(VERSION_V2_STATUSES)
  status?: VersionV2Status;

  @IsOptional()
  @IsUUID()
  environment_id?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  per_page?: number = 20;
}

@Exclude()
export class VersionV2ResponseDto {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  description: string | null;

  @Expose()
  status: VersionV2Status;

  @Expose({ name: 'environment_id' })
  environmentId: string | null;

  @Expose({ name: 'parent_version_id' })
  parentVersionId: string | null;

  @Expose({ name: 'created_by' })
  createdBy: string | null;

  @Expose({ name: 'published_at' })
  publishedAt: Date | null;

  @Expose({ name: 'released_at' })
  releasedAt: Date | null;
}

@Exclude()
export class ListVersionsV2ResponseDto {
  @Expose()
  @Type(() => VersionV2ResponseDto)
  data: VersionV2ResponseDto[];

  @Expose()
  @Type(() => PaginationV2ResponseDto)
  pagination: PaginationV2ResponseDto;
}

// The released version is the one the app points at (`apps.current_version_id`); the row's own status stays PUBLISHED.
export const versionV2Status = (
  version: Pick<AppVersion, 'id' | 'status'>,
  releasedVersionId: string | null | undefined
): VersionV2Status => {
  if (releasedVersionId && version.id === releasedVersionId) return 'released';
  return version.status === AppVersionStatus.DRAFT ? 'draft' : 'published';
};

export const toVersionV2Response = (
  version: AppVersion,
  releasedVersionId: string | null | undefined
): VersionV2ResponseDto =>
  Object.assign(new VersionV2ResponseDto(), {
    id: version.id,
    name: version.name,
    description: version.description ?? null,
    status: versionV2Status(version, releasedVersionId),
    environmentId: version.currentEnvironmentId ?? null,
    parentVersionId: version.parentVersionId ?? null,
    createdBy: version.createdBy ?? null,
    publishedAt: version.publishedAt ?? null,
    releasedAt: version.releasedAt ?? null,
  });

export const toListVersionsV2Response = (
  rows: AppVersion[],
  releasedVersionId: string | null | undefined,
  pagination: { page: number; perPage: number; totalCount: number }
): ListVersionsV2ResponseDto =>
  Object.assign(new ListVersionsV2ResponseDto(), {
    data: rows.map((row) => toVersionV2Response(row, releasedVersionId)),
    pagination: Object.assign(new PaginationV2ResponseDto(), pagination),
  });
