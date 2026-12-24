import { IsUUID, IsOptional, IsString, Matches, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class CloneResourcesDto {
  @IsOptional()
  // @Type is what turns each plain entry into CloneAppDto; without it @ValidateNested never
  // sees a class instance and the per-entry @IsUUID silently does not run.
  @ValidateNested({ each: true })
  @Type(() => CloneAppDto)
  app: CloneAppDto[];

  @IsOptional()
  tooljet_database: CloneTooljetDatabaseDto[];

  @IsUUID()
  organization_id: string;

  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class CloneAppDto {
  @IsUUID()
  id: string;

  @IsString()
  @Matches(/^[^/\\]*$/, { message: "Name should not contain '/' or '\\'" })
  name: string;
}

export class CloneTooljetDatabaseDto {
  @IsUUID()
  id: string;
}
