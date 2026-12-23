import {
  DASHBOARD_SORTS,
  DashboardSort,
  multiSelect,
  APP_FILTERS,
  AppFilter,
  USED_IN_FILTERS,
  USED_IN_SORTS,
  UsedInFilter,
} from '@modules/apps/dashboard/sort';
import { Exclude, Expose, Transform, Type } from 'class-transformer';
import { IsEnum, IsIn, IsArray, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { APP_TYPES } from '@modules/apps/constants';
import { AppActions, AppGitState, FolderActions } from '../actions';

export class ListAppsV2QueryDto {
  @IsOptional()
  @IsIn([...DASHBOARD_SORTS, ...USED_IN_SORTS])
  sort?: DashboardSort;

  // Modules and workflows only.
  @IsOptional()
  @IsIn(USED_IN_FILTERS)
  used_in?: UsedInFilter;

  @IsOptional()
  @Transform(({ value }) => multiSelect(value))
  @IsArray()
  @IsIn(APP_FILTERS, { each: true })
  filter?: AppFilter[];

  @IsEnum(APP_TYPES)
  type: APP_TYPES;

  @IsOptional()
  @IsUUID()
  branch_id?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  page_size = 50;

  @IsOptional()
  @IsUUID()
  folder_id?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' && value.trim() ? value.trim() : undefined))
  @IsString()
  @Length(1, 100)
  search?: string;
}

export interface RefDto {
  id: string;
  name: string;
}

@Exclude()
export class DashboardEntryDto {
  @Expose() kind: 'app' | 'folder';
  @Expose() id: string;
  @Expose() name: string;
  @Expose() slug?: string;
  @Expose() icon?: string | null;
  @Expose({ name: 'icon_color' }) iconColor?: string | null;
  @Expose({ name: 'build_mode' }) buildMode?: 'visual' | 'code';
  @Expose() folder?: RefDto | null;
  @Expose({ name: 'released_version' }) releasedVersion?: string | null;
  @Expose({ name: 'app_count' }) appCount?: number;
  @Expose({ name: 'last_modified_at' }) lastModifiedAt: Date;
  @Expose({ name: 'modified_by' }) modifiedBy: RefDto | null;
  @Expose({ name: 'last_viewed_at' }) lastViewedAt: Date | null;
  @Expose() owner: RefDto | null;
  @Expose() pinned: boolean;
  @Expose() actions: AppActions | FolderActions;
  @Expose({ name: 'created_at' }) createdAt?: Date | null;
  @Expose() git?: AppGitState | null;
  // Modules and workflows only: the apps, modules and workflows that embed this module or call this workflow on the
  // listed branch.
  // Absent (not null) when the count does not apply to this entry.
  @Expose({ name: 'used_in_count' }) usedInCount?: number;
}

@Exclude()
export class ListAppsV2ResponseDto {
  @Expose() @Type(() => DashboardEntryDto) items: DashboardEntryDto[];
  @Expose() page: number;
  @Expose({ name: 'page_size' }) pageSize: number;
  @Expose() total: number;
  @Expose() counts: { pinned: number; folders: number; apps: number };
  @Expose() folder: RefDto | null;
}
