import { Exclude, Expose } from 'class-transformer';
import { IsDefined, IsObject, IsOptional, IsUUID } from 'class-validator';

// Accepts what the export answers, so an export re-imports unchanged.
export class ImportResourceV2Dto {
  @IsDefined()
  @IsObject()
  definition: Record<string, unknown>;
}

export class ExportResourceV2QueryDto {
  @IsOptional()
  @IsUUID()
  version_id?: string;
}

// The definition is the exported resource itself, an open-ended shape; credentials are stripped before it gets here.
@Exclude()
export class ExportResourceV2ResponseDto {
  @Expose()
  definition: Record<string, unknown>;
}
