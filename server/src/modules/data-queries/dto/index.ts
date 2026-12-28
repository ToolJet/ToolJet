import { Transform } from 'class-transformer';
import { LIBRARY_OPTIONS_MAX_LENGTH, MaxJsonLength } from '@modules/query-library/dto';
import {
  IsUUID,
  IsString,
  IsOptional,
  IsObject,
  IsNotEmpty,
  IsArray,
  IsNumber,
  IsIn,
  IsBoolean,
} from 'class-validator';
import { sanitizeInput } from 'src/helpers/utils.helper';
import { PartialType } from '@nestjs/mapped-types';

export class CreateDataQueryDto {
  @IsUUID()
  @IsOptional()
  app_version_id: string;

  @IsString()
  @Transform(({ value }) => sanitizeInput(value))
  @IsNotEmpty()
  kind: string;

  @IsString()
  @Transform(({ value }) => sanitizeInput(value))
  @IsNotEmpty()
  @IsOptional()
  type: string;

  @IsOptional()
  query: object;

  @IsString()
  @Transform(({ value }) => sanitizeInput(value))
  @IsNotEmpty()
  name: string;

  @IsObject()
  options: object;

  @IsObject()
  @IsOptional()
  resolvedOptions: object;

  @IsUUID()
  @IsOptional()
  folder_id: string;
}

export class UpdateDataQueryDto extends PartialType(CreateDataQueryDto) {}

export class RunDataQueryDto extends UpdateDataQueryDto {
  // 'refresh' (EE response cache): drop every cached response of the query, run it, and cache this result.
  @IsOptional()
  @IsIn(['refresh'])
  cacheControl?: 'refresh';
}

export class StreamDataQueryDto extends RunDataQueryDto {
  // Last offset the app saw per partition key, sent on reconnect so the stream resumes without a gap.
  @IsOptional()
  @IsObject()
  resumeFrom?: Record<string, number>;

  // Editor preview: capped at QUERY_STREAM_PREVIEW_MAX_DURATION_MS.
  @IsOptional()
  @IsBoolean()
  preview?: boolean;
}

export interface IUpdatingReferencesOptions {
  id: string;
  options: object;
}

export class UpdatingReferencesOptionsDto {
  @IsUUID()
  app_version_id: string;

  @IsArray()
  data_queries_options: IUpdatingReferencesOptions[];
}

export class UpdateSourceDto {
  @IsNotEmpty()
  @IsUUID()
  data_source_id: string;
}

export class ListTablesDto {
  @IsString()
  @IsOptional()
  schema?: string;

  @IsString()
  @IsOptional()
  datasetId?: string;

  @IsString()
  @IsOptional()
  search?: string;

  @Transform(({ value }) => parseInt(value, 10))
  @IsNumber()
  @IsOptional()
  page?: number;

  @Transform(({ value }) => parseInt(value, 10))
  @IsNumber()
  @IsOptional()
  limit?: number;
}

export class RunLibraryQueryDto {
  @IsObject()
  @IsOptional()
  @MaxJsonLength(LIBRARY_OPTIONS_MAX_LENGTH)
  inputs?: Record<string, unknown>;
}

export class AddToLibraryDto {
  @IsString()
  @Transform(({ value }) => sanitizeInput(value))
  @IsNotEmpty()
  name: string;

  // The app query's options as the client saw them; compared with the stored row to refuse a stale conversion.
  @IsObject()
  sourceOptions: Record<string, unknown>;

  // The query logic for the library copy: app references already turned into `{{input.x}}`.
  @IsObject()
  libraryOptions: Record<string, unknown>;

  // Input name -> the original expression the app fills it with.
  @IsObject()
  inputs: Record<string, string>;
}
