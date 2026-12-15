import { Exclude, Expose, Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import { PaginationV2ResponseDto } from '@modules/external-apis/dto';
import { FolderNameField } from '.';

export class CreateFolderV2Dto {
  @FolderNameField()
  name: string;
}

export class UpdateFolderV2Dto {
  @IsOptional()
  @FolderNameField()
  name?: string;
}

export class GetFolderV2QueryDto {
  @IsOptional()
  @IsUUID()
  branch_id?: string;
}

export class ListFoldersV2QueryDto extends GetFolderV2QueryDto {
  @IsOptional()
  @IsString()
  search?: string;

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
export class FolderV2ResponseDto {
  @Expose()
  id: string;

  @Expose()
  name: string;
}

@Exclude()
export class ListFoldersV2ResponseDto {
  @Expose()
  @Type(() => FolderV2ResponseDto)
  data: FolderV2ResponseDto[];

  @Expose()
  @Type(() => PaginationV2ResponseDto)
  pagination: PaginationV2ResponseDto;
}

export const toFolderV2Response = ({ id, name }: { id: string; name: string }): FolderV2ResponseDto =>
  Object.assign(new FolderV2ResponseDto(), { id, name });

export const toListFoldersV2Response = (
  rows: { id: string; name: string }[],
  pagination: { page: number; perPage: number; totalCount: number }
): ListFoldersV2ResponseDto =>
  Object.assign(new ListFoldersV2ResponseDto(), {
    data: rows.map(toFolderV2Response),
    pagination: Object.assign(new PaginationV2ResponseDto(), pagination),
  });
