import { IsArray, IsBoolean, IsNumber, IsOptional, IsString, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

// Nested fields stay optional here: the service reports header problems with its own messages.
class EndpointHeaderDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  value?: string;
}

// Checks types only. licenseType and provider values are validated by the service, so its error messages stay as they are.
// Every field needs a decorator: the global ValidationPipe runs with whitelist: true and strips the rest.
export class UpdateAiKeyDto {
  @IsOptional()
  @IsString()
  apikey?: string;

  @IsString()
  licenseType: string;

  @IsOptional()
  @IsBoolean()
  useEnvironmentConfig?: boolean;

  @IsOptional()
  @IsString()
  provider?: string;

  @IsOptional()
  @IsString()
  model?: string;

  @IsOptional()
  @IsNumber()
  modelContextWindow?: number;

  @IsOptional()
  @IsBoolean()
  confirmPrivateEndpointRemoval?: boolean;

  @IsOptional()
  @IsString()
  baseUrl?: string;

  @IsOptional()
  @IsString()
  authType?: string;

  @IsOptional()
  @IsString()
  headerName?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EndpointHeaderDto)
  headers?: EndpointHeaderDto[];
}
