import { Exclude, Expose, Type } from 'class-transformer';
import { IsOptional, IsUUID } from 'class-validator';
import { AppNameField } from '@modules/apps/dto';
import { AppV2ResponseDto, ListAppsV2ResponseDto } from '@modules/apps/dto/v2';
import { PaginationV2ResponseDto } from '@modules/external-apis/dto';

export class CreateModuleV2Dto {
  @AppNameField()
  name: string;

  @IsOptional()
  @IsUUID()
  folder_id?: string | null;
}

export class UpdateModuleV2Dto {
  @IsOptional()
  @AppNameField()
  name?: string;

  // null takes the module out of its folder; absent leaves it where it is.
  @IsOptional()
  @IsUUID()
  folder_id?: string | null;
}

@Exclude()
export class ModuleV2ResponseDto {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose({ name: 'folder_id' })
  folderId: string | null;

  @Expose({ name: 'correlation_id' })
  correlationId: string;
}

@Exclude()
export class ListModulesV2ResponseDto {
  @Expose()
  @Type(() => ModuleV2ResponseDto)
  data: ModuleV2ResponseDto[];

  @Expose()
  @Type(() => PaginationV2ResponseDto)
  pagination: PaginationV2ResponseDto;
}

// The apps v2 service answers every app type in the app shape; a module has no slug.
export const toModuleV2Response = ({ id, name, folderId, correlationId }: AppV2ResponseDto): ModuleV2ResponseDto =>
  Object.assign(new ModuleV2ResponseDto(), { id, name, folderId, correlationId });

export const toListModulesV2Response = ({ data, pagination }: ListAppsV2ResponseDto): ListModulesV2ResponseDto =>
  Object.assign(new ListModulesV2ResponseDto(), { data: data.map(toModuleV2Response), pagination });
