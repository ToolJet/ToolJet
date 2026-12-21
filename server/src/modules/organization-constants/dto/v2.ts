import { Exclude, Expose, Type } from 'class-transformer';
import {
  Allow,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaginationV2ResponseDto } from '@modules/external-apis/dto';
import { OrganizationConstantType } from '../constants';
import { ConstantSourceV2 } from '../types/v2';
import { ConstantNameField, ConstantValueField } from '.';

export const CONSTANT_TYPES_V2 = [OrganizationConstantType.GLOBAL, OrganizationConstantType.SECRET] as const;
export const CONSTANT_SOURCES_V2: ConstantSourceV2[] = ['managed', 'env'];
// Writes this value to every environment of the workspace.
export const ALL_ENVIRONMENTS_V2 = '*';
export const MASKED_SECRET_V2 = '**********';

export class ConstantValueV2Dto {
  @IsString()
  environment_id: string;

  @ConstantValueField()
  value: string;
}

export class CreateConstantV2Dto {
  @ConstantNameField()
  name: string;

  @IsIn(CONSTANT_TYPES_V2)
  type: OrganizationConstantType;

  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => ConstantValueV2Dto)
  values: ConstantValueV2Dto[];
}

export class UpdateConstantV2Dto {
  @IsOptional()
  @ConstantNameField()
  name?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ConstantValueV2Dto)
  values?: ConstantValueV2Dto[];

  // Kept through the whitelist only so the service can refuse them with the spec's codes.
  @Allow()
  type?: unknown;

  @Allow()
  source?: unknown;
}

export class ListConstantsV2QueryDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsIn(CONSTANT_TYPES_V2)
  type?: OrganizationConstantType;

  @IsOptional()
  @IsIn(CONSTANT_SOURCES_V2)
  source?: ConstantSourceV2;

  @IsOptional()
  @IsUUID()
  environment_id?: string;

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
export class ConstantValueV2ResponseDto {
  @Expose() environment_id: string;
  @Expose() environment_name: string;
  @Expose() value: string;
}

@Exclude()
export class ConstantV2ResponseDto {
  @Expose() id: string;
  @Expose() name: string;
  @Expose() type: OrganizationConstantType;

  @Expose()
  @Type(() => ConstantValueV2ResponseDto)
  values: ConstantValueV2ResponseDto[];

  @Expose() source: ConstantSourceV2;
}

@Exclude()
export class ListConstantsV2ResponseDto {
  @Expose()
  @Type(() => ConstantV2ResponseDto)
  data: ConstantV2ResponseDto[];

  @Expose()
  @Type(() => PaginationV2ResponseDto)
  pagination: PaginationV2ResponseDto;
}
