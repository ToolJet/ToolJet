import { Exclude, Expose, plainToInstance, Transform, Type } from 'class-transformer';
import { IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import { App } from '@entities/app.entity';
import { PaginationV2ResponseDto } from '@modules/external-apis/dto';
import { AppNameField, AppSlugField } from '.';

export class CreateAppV2Dto {
  @AppNameField()
  name: string;

  @IsOptional()
  @AppSlugField()
  @IsNotEmpty({ message: 'App slug should not be empty' })
  slug?: string;

  @IsOptional()
  @IsUUID()
  folder_id?: string | null;
}

export class UpdateAppV2Dto {
  @IsOptional()
  @AppNameField()
  name?: string;

  @IsOptional()
  @AppSlugField()
  @IsNotEmpty({ message: 'App slug should not be empty' })
  slug?: string;

  // null takes the app out of its folder; absent leaves it where it is.
  @IsOptional()
  @IsUUID()
  folder_id?: string | null;
}

export class ListAppsV2QueryDto {
  @IsOptional()
  @IsString()
  search?: string;

  // A folder id, or the literal `null` for apps outside any folder.
  @IsOptional()
  @Transform(({ value }) => (value === 'null' ? null : value))
  @IsUUID()
  folder_id?: string | null;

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
export class AppV2ResponseDto {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  slug: string;

  @Expose({ name: 'folder_id' })
  folderId: string | null;

  @Expose({ name: 'correlation_id' })
  correlationId: string;
}

@Exclude()
export class ListAppsV2ResponseDto {
  @Expose()
  @Type(() => AppV2ResponseDto)
  data: AppV2ResponseDto[];

  @Expose()
  @Type(() => PaginationV2ResponseDto)
  pagination: PaginationV2ResponseDto;
}

export interface AppV2Row {
  id: string;
  name: string;
  slug: string;
  folderId: string | null;
  correlationId: string;
}

export const appV2Row = (
  app: Pick<App, 'id' | 'name' | 'slug' | 'co_relation_id'>,
  folderId: string | null
): AppV2Row => ({
  id: app.id,
  name: app.name,
  slug: app.slug,
  folderId,
  correlationId: app.co_relation_id,
});

const toPlain = (row: AppV2Row) => ({
  id: row.id,
  name: row.name,
  slug: row.slug,
  folder_id: row.folderId,
  correlation_id: row.correlationId,
});

export const toAppV2Response = (row: AppV2Row): AppV2ResponseDto => plainToInstance(AppV2ResponseDto, toPlain(row));

export const toListAppsV2Response = (
  rows: AppV2Row[],
  pagination: { page: number; perPage: number; totalCount: number }
): ListAppsV2ResponseDto =>
  plainToInstance(ListAppsV2ResponseDto, {
    data: rows.map(toPlain),
    pagination: { page: pagination.page, per_page: pagination.perPage, total_count: pagination.totalCount },
  });
