import { Exclude, Expose, Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import { PaginationV2ResponseDto } from '@modules/external-apis/dto';

export const MASKED_OPTION_VALUE = '**********';

class PageV2QueryDto {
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

export class ListDataSourcesV2QueryDto extends PageV2QueryDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsString()
  kind?: string;

  @IsOptional()
  @IsUUID()
  environment_id?: string;
}

export class GetDataSourceV2QueryDto {
  @IsOptional()
  @IsUUID()
  environment_id?: string;
}

export class ListDataSourceQueriesV2QueryDto extends PageV2QueryDto {}

export class TestDataSourceConnectionV2Dto {
  @IsOptional()
  @IsUUID()
  environment_id?: string;
}

@Exclude()
export class DataSourceOptionValueV2ResponseDto {
  @Expose()
  key: string;

  @Expose()
  value: unknown;

  @Expose()
  encrypted: boolean;
}

@Exclude()
export class DataSourceEnvironmentOptionsV2ResponseDto {
  @Expose({ name: 'environment_id' })
  environmentId: string;

  @Expose()
  @Type(() => DataSourceOptionValueV2ResponseDto)
  values: DataSourceOptionValueV2ResponseDto[];
}

@Exclude()
export class DataSourceV2ResponseDto {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  kind: string;

  @Expose({ name: 'correlation_id' })
  correlationId: string;

  @Expose()
  @Type(() => DataSourceEnvironmentOptionsV2ResponseDto)
  options: DataSourceEnvironmentOptionsV2ResponseDto[];
}

@Exclude()
export class ListDataSourcesV2ResponseDto {
  @Expose()
  @Type(() => DataSourceV2ResponseDto)
  data: DataSourceV2ResponseDto[];

  @Expose()
  @Type(() => PaginationV2ResponseDto)
  pagination: PaginationV2ResponseDto;
}

@Exclude()
export class DataSourceQueryV2ResponseDto {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose({ name: 'app_id' })
  appId: string;

  @Expose({ name: 'app_name' })
  appName: string;

  @Expose({ name: 'version_id' })
  versionId: string;
}

@Exclude()
export class ListDataSourceQueriesV2ResponseDto {
  @Expose()
  @Type(() => DataSourceQueryV2ResponseDto)
  data: DataSourceQueryV2ResponseDto[];

  @Expose()
  @Type(() => PaginationV2ResponseDto)
  pagination: PaginationV2ResponseDto;
}

@Exclude()
export class TestDataSourceConnectionV2ResponseDto {
  @Expose()
  status: 'ok' | 'failed';

  @Expose()
  message?: string;
}

type StoredOption = { value?: unknown; encrypted?: boolean };

// OAuth tokens live in datasource_user_token_data; legacy rows may still carry them inline.
const TOKEN_OPTION_KEYS = new Set(['access_token', 'refresh_token', 'tokenData', 'token_data']);

/** Stored options as v2 values; encrypted ones are masked, so no credential leaves the server. */
export const toDataSourceOptionValuesV2 = (rawOptions: unknown): DataSourceOptionValueV2ResponseDto[] => {
  const options = (typeof rawOptions === 'string' ? JSON.parse(rawOptions) : (rawOptions ?? {})) as Record<
    string,
    StoredOption
  >;
  return Object.entries(options)
    .filter(([key]) => !TOKEN_OPTION_KEYS.has(key))
    .map(([key, option]) => {
      const encrypted = option?.encrypted === true;
      return Object.assign(new DataSourceOptionValueV2ResponseDto(), {
        key,
        value: encrypted ? MASKED_OPTION_VALUE : (option?.value ?? null),
        encrypted,
      });
    });
};

export const toDataSourceV2Response = (
  { id, name, kind, correlationId }: { id: string; name: string; kind: string; correlationId: string | null },
  options: { environmentId: string; options: unknown }[]
): DataSourceV2ResponseDto =>
  Object.assign(new DataSourceV2ResponseDto(), {
    id,
    name,
    kind,
    correlationId: correlationId ?? id,
    options: options.map(({ environmentId, options: stored }) =>
      Object.assign(new DataSourceEnvironmentOptionsV2ResponseDto(), {
        environmentId,
        values: toDataSourceOptionValuesV2(stored),
      })
    ),
  });

export const toDataSourceQueryV2Response = (row: {
  id: string;
  name: string;
  appId: string;
  appName: string;
  versionId: string;
}): DataSourceQueryV2ResponseDto => Object.assign(new DataSourceQueryV2ResponseDto(), row);

export const toTestDataSourceConnectionV2Response = (
  status: 'ok' | 'failed',
  message?: string
): TestDataSourceConnectionV2ResponseDto =>
  Object.assign(new TestDataSourceConnectionV2ResponseDto(), { status, ...(status === 'failed' ? { message } : {}) });
