import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

// Only an OpenAI-compatible save reads the endpoint fields. Other saves ignore them, so they are not checked there.
const COMPATIBLE_PROVIDER = 'openai_compatible';
const isCompatibleSave = (dto: UpdateAiKeyDto) => dto.provider === COMPATIBLE_PROVIDER;

// One extra header of an OpenAI-compatible endpoint. A row sent without a value keeps the saved value.
export class UpdateAiKeyHeaderDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  value?: string;
}

// Checks types only. Allowed values (licenseType, provider, authType, the confirmation) and the endpoint rules
// stay with the service, so its error messages stay as they are.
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
  @ValidateIf(isCompatibleSave)
  @IsOptional()
  @IsString()
  baseUrl?: string;

  @ValidateIf(isCompatibleSave)
  @IsOptional()
  @IsString()
  authType?: string;

  // Read only for custom-header authentication.
  @ValidateIf((dto: UpdateAiKeyDto) => isCompatibleSave(dto) && dto.authType === 'custom')
  @IsOptional()
  @IsString()
  headerName?: string;

  @ValidateIf(isCompatibleSave)
  @IsOptional()
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => UpdateAiKeyHeaderDto)
  headers?: UpdateAiKeyHeaderDto[];

  // Sent only by the switch back to managed credits. Any value marks the request as that switch for the service.
  @IsOptional()
  @IsBoolean()
  confirmPrivateEndpointRemoval?: boolean;
}
