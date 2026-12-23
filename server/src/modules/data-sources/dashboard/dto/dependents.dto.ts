import { Exclude, Expose, Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';

export const DEPENDENT_TYPES = ['app', 'module', 'workflow'] as const;
export type DependentType = (typeof DEPENDENT_TYPES)[number];

export class ListDependentsQueryDto {
  @IsOptional()
  @IsUUID()
  branch_id?: string;

  // Without a branch_id, `scope=all` lists every branch (what a delete with no branch checks).
  @IsOptional()
  @IsIn(['all'])
  scope?: 'all';

  @IsOptional()
  @IsIn(DEPENDENT_TYPES)
  type?: DependentType;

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
export class DependentOwnerDto {
  @Expose() id: string;
  @Expose() name: string;
}

@Exclude()
export class DependentItemDto {
  @Expose() id: string;
  @Expose() slug: string;
  @Expose() name: string;
  @Expose() type: DependentType;
  // Under scope=all: the default branch if the app is on it, else its lowest branch id.
  @Expose() branch_id: string;
  // Null when the owner is unknown or the user no longer exists.
  @Expose() @Type(() => DependentOwnerDto) owner: DependentOwnerDto | null;
  @Expose() has_access: boolean;
  @Expose() in_released_version: boolean;
}

@Exclude()
export class DependentResourceDto {
  @Expose() id: string;
  @Expose() name: string;
}

@Exclude()
export class DependentSummaryDto {
  @Expose() total: number;
  @Expose() unhydrated: number;
}

@Exclude()
export class ListDependentsResponseDto {
  @Expose() @Type(() => DependentResourceDto) resource: DependentResourceDto;
  @Expose() @Type(() => DependentSummaryDto) summary: DependentSummaryDto;
  @Expose() @Type(() => DependentItemDto) items: DependentItemDto[];
  @Expose() page: number;
  @Expose() page_size: number;
}
