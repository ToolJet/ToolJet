import { IsUUID } from 'class-validator';
import { Exclude, Expose, Type } from 'class-transformer';

export class AgentModelsQueryDto {
  @IsUUID()
  dataSourceId: string;

  @IsUUID()
  environmentId: string;
}

@Exclude()
export class AgentModelOptionDto {
  @Expose()
  id: string;

  @Expose()
  label: string;
}

@Exclude()
export class AgentModelsResponseDto {
  @Expose()
  @Type(() => AgentModelOptionDto)
  models: AgentModelOptionDto[];

  /** Used when the AI model query has no model set. */
  @Expose()
  defaultModel: string;

  /** The provider's error when the list could not be loaded; the model ID can still be typed. */
  @Expose()
  error?: string;
}
