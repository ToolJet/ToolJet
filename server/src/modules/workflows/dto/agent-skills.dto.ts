import { Transform } from 'class-transformer';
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

export class AgentSkillSummaryDto {
  id: string;
  name: string;
  description: string;
  updatedAt: string;
  updatedBy: { id: string; name: string } | null;
}

export class AgentSkillDto extends AgentSkillSummaryDto {
  instructions: string;
  createdAt: string;
}

export class AgentSkillListResponseDto {
  skills: AgentSkillSummaryDto[];
}

export class AgentSkillUsageDto {
  workflowId: string;
  workflowName: string;
  nodeLabels: string[];
}

export class AgentSkillUsagesResponseDto {
  usages: AgentSkillUsageDto[];
}
