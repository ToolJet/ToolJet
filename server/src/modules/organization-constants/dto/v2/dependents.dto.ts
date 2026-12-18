import { Exclude, Expose, Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';

export const CONSTANT_DEPENDENT_TYPES = ['app', 'module', 'workflow', 'data_source'] as const;
export type ConstantDependentType = (typeof CONSTANT_DEPENDENT_TYPES)[number];

export class ListConstantDependentsQueryDto {
  @IsOptional()
  @IsUUID()
  branch_id?: string;

  // Without a branch_id, `scope=all` lists every branch (what a delete with no branch checks).
  @IsOptional()
  @IsIn(['all'])
  scope?: 'all';

  @IsOptional()
  @IsIn(CONSTANT_DEPENDENT_TYPES)
  type?: ConstantDependentType;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' && value.trim() ? value.trim() : undefined))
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
export class ConstantDependentOwnerDto {
  @Expose() id: string;
  @Expose() name: string;
}

@Exclude()
export class ConstantDependentItemDto {
  @Expose() id: string;
  // Null for a data source, which has no slug.
  @Expose() slug: string | null;
  @Expose() name: string;
  @Expose() type: ConstantDependentType;
  // Under scope=all: the default branch if the use is on it, else its lowest branch id.
  @Expose() branch_id: string;
  // Null when the owner is unknown or the user no longer exists.
  @Expose() @Type(() => ConstantDependentOwnerDto) owner: ConstantDependentOwnerDto | null;
  @Expose() has_access: boolean;
  // Always false for a data source, which has no release.
  @Expose() in_released_version: boolean;
  // `['All']` for an app, module or workflow (uses are per version); the environment names for a data source.
  @Expose() environments: string[];
}

@Exclude()
export class ConstantDependentResourceDto {
  @Expose() id: string;
  @Expose() name: string;
}

@Exclude()
export class ConstantDependentSummaryDto {
  @Expose() total: number;
  // Environments the constant is in use in: all of the workspace's once any app, module or workflow uses it.
  @Expose() environments: number;
  @Expose() unhydrated: number;
}

@Exclude()
export class ListConstantDependentsResponseDto {
  @Expose() @Type(() => ConstantDependentResourceDto) resource: ConstantDependentResourceDto;
  @Expose() @Type(() => ConstantDependentSummaryDto) summary: ConstantDependentSummaryDto;
  @Expose() @Type(() => ConstantDependentItemDto) items: ConstantDependentItemDto[];
  @Expose() page: number;
  @Expose() page_size: number;
}
