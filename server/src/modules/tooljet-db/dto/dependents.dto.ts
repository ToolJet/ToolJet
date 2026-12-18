import { Exclude, Expose, Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';

export const TABLE_DEPENDENT_TYPES = ['app', 'module', 'workflow', 'table'] as const;
export type TableDependentTypeFilter = (typeof TABLE_DEPENDENT_TYPES)[number];

export class ListTableDependentsQueryDto {
  @IsOptional()
  @IsUUID()
  branch_id?: string;

  // Without a branch_id, `scope=all` lists every branch (what a drop checks).
  @IsOptional()
  @IsIn(['all'])
  scope?: 'all';

  @IsOptional()
  @IsIn(TABLE_DEPENDENT_TYPES)
  type?: TableDependentTypeFilter;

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

export const TABLE_USED_IN_FILTERS = ['used', 'unused'] as const;
export const TABLE_LIST_INCLUDES = ['used_in'] as const;
export const TABLE_LIST_SORTS = ['used_in_desc', 'used_in_asc'] as const;

export class ListTablesQueryDto {
  // Keeps the tables with (`used`) or without (`unused`) dependents.
  @IsOptional()
  @IsIn(TABLE_USED_IN_FILTERS)
  used_in?: (typeof TABLE_USED_IN_FILTERS)[number];

  // Name order unless a usage sort is asked for.
  @IsOptional()
  @IsIn(TABLE_LIST_SORTS)
  sort?: (typeof TABLE_LIST_SORTS)[number];

  // `used_in` adds `used_in_count` to each table; the usage scan runs only for it, the `used_in` filter or a usage sort.
  @IsOptional()
  @IsIn(TABLE_LIST_INCLUDES)
  include?: (typeof TABLE_LIST_INCLUDES)[number];

  // The branch whose apps count toward `used_in_count`; every branch when absent.
  @IsOptional()
  @IsUUID()
  branch_id?: string;
}

@Exclude()
export class TableDependentOwnerDto {
  @Expose() id: string;
  @Expose() name: string;
}

@Exclude()
export class TableDependentItemDto {
  @Expose() id: string;
  // Null for a table, which has no slug.
  @Expose() slug: string | null;
  @Expose() name: string;
  @Expose() type: TableDependentTypeFilter;
  // Under scope=all: the default branch if the app is on it, else its lowest branch id. A table: the default branch.
  @Expose() branch_id: string | null;
  // Null for a table, and when the owner is unknown or the user no longer exists.
  @Expose() @Type(() => TableDependentOwnerDto) owner: TableDependentOwnerDto | null;
  @Expose() has_access: boolean;
  // Always false for a table.
  @Expose() in_released_version: boolean;
  // True when only raw SQL text names the table; a visual-builder query or a foreign key is exact.
  @Expose() may_use: boolean;
  // The foreign key of a table, such as `Foreign key: parent_id -> orders.id`; null for an app, module or workflow.
  @Expose() detail: string | null;
}

@Exclude()
export class TableDependentsResourceDto {
  @Expose() id: string;
  @Expose() name: string;
}

@Exclude()
export class TableDependentsSummaryDto {
  @Expose() total: number;
  // total = exact + may_use.
  @Expose() exact: number;
  @Expose() may_use: number;
  @Expose() unhydrated: number;
}

@Exclude()
export class ListTableDependentsResponseDto {
  @Expose() @Type(() => TableDependentsResourceDto) resource: TableDependentsResourceDto;
  @Expose() @Type(() => TableDependentsSummaryDto) summary: TableDependentsSummaryDto;
  @Expose() @Type(() => TableDependentItemDto) items: TableDependentItemDto[];
  @Expose() page: number;
  @Expose() page_size: number;
}
