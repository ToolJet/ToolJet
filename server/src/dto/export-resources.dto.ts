import { IsUUID, IsOptional, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class ExportResourcesDto {
  // @Type is what makes @ValidateNested see a class instance and run the per-entry @IsUUID.
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => ExportAppDto)
  app: ExportAppDto[];

  @IsOptional()
  tooljet_database: ExportTooljetDatabaseDto[];

  @IsUUID()
  organization_id: string;
}

export class ExportAppDto {
  @IsUUID()
  id: string;

  @IsOptional()
  search_params: any;
}

export class ExportTooljetDatabaseDto {
  @IsUUID()
  table_id: string;

  // @IsOptional()
  // data: boolean;
}
