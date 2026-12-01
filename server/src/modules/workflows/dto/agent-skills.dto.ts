import { Exclude, Expose, Transform, Type } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export const AGENT_SKILL_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]*$/;
export const AGENT_SKILL_NAME_MAX = 64;
export const AGENT_SKILL_DESCRIPTION_MAX = 300;
export const AGENT_SKILL_INSTRUCTIONS_MAX = 50_000;

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const NAME_MESSAGE = 'name must start with a letter and use only letters, digits and underscores';

export class CreateAgentSkillDto {
  @IsString()
  @MaxLength(AGENT_SKILL_NAME_MAX)
  @Matches(AGENT_SKILL_NAME_PATTERN, { message: NAME_MESSAGE })
  name: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(AGENT_SKILL_DESCRIPTION_MAX)
  description: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(AGENT_SKILL_INSTRUCTIONS_MAX)
  instructions: string;
}

export class UpdateAgentSkillDto {
  @IsOptional()
  @IsString()
  @MaxLength(AGENT_SKILL_NAME_MAX)
  @Matches(AGENT_SKILL_NAME_PATTERN, { message: NAME_MESSAGE })
  name?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(AGENT_SKILL_DESCRIPTION_MAX)
  description?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(AGENT_SKILL_INSTRUCTIONS_MAX)
  instructions?: string;
}

@Exclude()
export class AgentSkillAuthorDto {
  @Expose()
  id: string;

  @Expose()
  name: string;
}

@Exclude()
export class AgentSkillSummaryDto {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  description: string;

  @Expose()
  updatedAt: string;

  @Expose()
  @Type(() => AgentSkillAuthorDto)
  updatedBy: AgentSkillAuthorDto | null;
}

@Exclude()
export class AgentSkillDto extends AgentSkillSummaryDto {
  @Expose()
  instructions: string;

  @Expose()
  createdAt: string;
}

@Exclude()
export class AgentSkillListResponseDto {
  @Expose()
  @Type(() => AgentSkillSummaryDto)
  skills: AgentSkillSummaryDto[];
}

@Exclude()
export class AgentSkillUsageDto {
  @Expose()
  workflowId: string;

  @Expose()
  workflowName: string;

  @Expose()
  nodeLabels: string[];
}

@Exclude()
export class AgentSkillUsagesResponseDto {
  @Expose()
  @Type(() => AgentSkillUsageDto)
  usages: AgentSkillUsageDto[];
}
