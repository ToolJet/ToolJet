import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsNumber, IsOptional, IsString, ValidateNested } from 'class-validator';

// One extra header of an OpenAI-compatible endpoint. A row sent without a value keeps the saved value.
export class UpdateAiKeyHeaderDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  value?: string;
}

// Checks types only. licenseType, provider, authType, the endpoint fields and the removal confirmation are
// validated by the service, so its error messages stay as they are.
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

  // OpenAI-compatible endpoint (self-hosted EE). `model` above carries its model ID and `apikey` its credential.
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
  @Type(() => UpdateAiKeyHeaderDto)
  headers?: UpdateAiKeyHeaderDto[];

  // Set only by the switch back to managed credits after a private endpoint lost its plan.
  @IsOptional()
  @IsBoolean()
  confirmPrivateEndpointRemoval?: boolean;
}
