import { IsUUID, IsOptional, IsString, Matches, ValidateNested, IsArray, ArrayMinSize } from 'class-validator';
import { Type } from 'class-transformer';

export class CloneResourcesDto {
  // service.clone() destructures app[0], so an empty list is a 500, not a clone.
  @IsArray()
  @ArrayMinSize(1)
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
