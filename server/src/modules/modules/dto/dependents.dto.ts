import { Exclude, Expose, Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';

export const MODULE_DEPENDENT_TYPES = ['app', 'module'] as const;
export type ModuleDependentType = (typeof MODULE_DEPENDENT_TYPES)[number];

const trimmed = ({ value }) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

export class ListModuleDependentsQueryDto {
  @IsOptional()
  @IsUUID()
  branch_id?: string;

  // Without a branch_id, `scope=all` lists every branch (what a delete with no branch checks).
  @IsOptional()
  @IsIn(['all'])
  scope?: 'all';

  // A version name or reference id. Draft and unpinned embeds always match.
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @Length(1, 200)
  version?: string;

  // Workflows cannot embed modules, so `workflow` is not accepted.
  @IsOptional()
  @IsIn(MODULE_DEPENDENT_TYPES)
  type?: ModuleDependentType;

  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @Length(1, 100)
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  page_size = 50;
}

@Exclude()
export class ModuleDependentOwnerDto {
  @Expose() id: string;
  @Expose() name: string;
}

@Exclude()
export class ModuleDependentUsesVersionDto {
  @Expose() kind: 'version' | 'draft' | 'unpinned';
  // Null for draft and unpinned embeds, which have no version name.
  @Expose() name: string | null;
}

@Exclude()
export class ModuleDependentItemDto {
  @Expose() id: string;
  @Expose() slug: string;
  @Expose() name: string;
  @Expose() type: ModuleDependentType;
  // Under scope=all: the default branch if the app is on it, else its lowest branch id.
  @Expose() branch_id: string;
  // Null when the owner is unknown or the user no longer exists.
  @Expose() @Type(() => ModuleDependentOwnerDto) owner: ModuleDependentOwnerDto | null;
  @Expose() has_access: boolean;
  @Expose() in_released_version: boolean;
  @Expose() @Type(() => ModuleDependentUsesVersionDto) uses_version: ModuleDependentUsesVersionDto;
}

@Exclude()
export class ModuleVersionOptionDto {
  @Expose() name: string;
  @Expose() reference_id: string | null;
  @Expose() released: boolean;
  @Expose() count: number;
}

@Exclude()
export class ModuleDependentsResourceDto {
  @Expose() id: string;
  @Expose() name: string;
}

@Exclude()
export class ModuleDependentsSummaryDto {
  @Expose() total: number;
  @Expose() versions: number;
  @Expose() unhydrated: number;
}

@Exclude()
export class ListModuleDependentsResponseDto {
  @Expose() @Type(() => ModuleDependentsResourceDto) resource: ModuleDependentsResourceDto;
  @Expose() @Type(() => ModuleDependentsSummaryDto) summary: ModuleDependentsSummaryDto;
  @Expose() @Type(() => ModuleVersionOptionDto) version_options: ModuleVersionOptionDto[];
  @Expose() @Type(() => ModuleDependentItemDto) items: ModuleDependentItemDto[];
  @Expose() page: number;
  @Expose() page_size: number;
}
