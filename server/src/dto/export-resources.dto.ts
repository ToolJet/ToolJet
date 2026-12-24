import { IsUUID, IsOptional, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class ExportResourcesDto {
  @IsOptional()
  // @Type is what turns each plain entry into ExportAppDto; without it @ValidateNested never
  // sees a class instance and the per-entry @IsUUID silently does not run.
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
