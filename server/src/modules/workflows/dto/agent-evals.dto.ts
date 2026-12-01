import { Exclude, Expose, Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import type { AgentEvalJudge, AgentEvalToolSetting } from '@entities/agent_eval_suite.entity';
import type { AgentEvalExpectedField } from '@entities/agent_eval_case.entity';

export const AGENT_EVAL_SUITE_NAME_MAX = 100;
export const AGENT_EVAL_CASE_NAME_MAX = 200;
export const AGENT_EVAL_IMPORT_TEXT_MAX = 2_000_000;

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class AgentEvalJudgeDto {
  @IsUUID()
  dataSourceId: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  model: string;
}

export class CreateAgentEvalSuiteDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(AGENT_EVAL_SUITE_NAME_MAX)
  name: string;

  @IsUUID()
  workflowId: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  agentNodeId: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => AgentEvalJudgeDto)
  judge?: AgentEvalJudge | null;

  // Deep validation (mode, result size) lives in validateToolSettings.
  @IsOptional()
  @IsObject()
  tools?: Record<string, AgentEvalToolSetting>;
}

export class UpdateAgentEvalSuiteDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(AGENT_EVAL_SUITE_NAME_MAX)
  name?: string;

  @IsOptional()
  @IsUUID()
  workflowId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  agentNodeId?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => AgentEvalJudgeDto)
  judge?: AgentEvalJudge | null;

  @IsOptional()
  @IsObject()
  tools?: Record<string, AgentEvalToolSetting>;
}

export class CreateAgentEvalCaseDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(AGENT_EVAL_CASE_NAME_MAX)
  name: string;

  @IsObject()
  input: Record<string, unknown>;

  @IsObject()
  expected: Record<string, AgentEvalExpectedField>;

  @IsOptional()
  @IsObject()
  stubs?: Record<string, Pick<AgentEvalToolSetting, 'result'>> | null;
}

export class UpdateAgentEvalCaseDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(AGENT_EVAL_CASE_NAME_MAX)
  name?: string;

  @IsOptional()
  @IsObject()
  input?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  expected?: Record<string, AgentEvalExpectedField>;

  @IsOptional()
  @IsObject()
  stubs?: Record<string, Pick<AgentEvalToolSetting, 'result'>> | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;
}

export class ImportAgentEvalCasesDto {
  @IsIn(['json', 'csv'])
  format: 'json' | 'csv';

  @IsString()
  @MaxLength(AGENT_EVAL_IMPORT_TEXT_MAX)
  text: string;

  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}

@Exclude()
export class AgentEvalAuthorDto {
  @Expose()
  id: string;

  @Expose()
  name: string;
}

@Exclude()
export class AgentEvalWorkflowDto {
  @Expose()
  id: string;

  @Expose()
  name: string;
}

@Exclude()
export class AgentEvalVariantResultDto {
  @Expose()
  label: string;

  @Expose()
  passRate: number | null;
}

@Exclude()
export class AgentEvalLastRunDto {
  @Expose()
  id: string;

  @Expose()
  status: string;

  @Expose()
  createdAt: string;

  @Expose()
  @Type(() => AgentEvalVariantResultDto)
  variants: AgentEvalVariantResultDto[];
}

@Exclude()
export class AgentEvalSuiteSummaryDto {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  @Type(() => AgentEvalWorkflowDto)
  workflow: AgentEvalWorkflowDto;

  @Expose()
  agentNodeId: string;

  @Expose()
  agentNodeName: string;

  @Expose()
  caseCount: number;

  @Expose()
  @Type(() => AgentEvalLastRunDto)
  lastRun: AgentEvalLastRunDto | null;

  @Expose()
  updatedAt: string;

  @Expose()
  @Type(() => AgentEvalAuthorDto)
  updatedBy: AgentEvalAuthorDto | null;
}

@Exclude()
export class AgentEvalSuiteDto extends AgentEvalSuiteSummaryDto {
  @Expose()
  judge: AgentEvalJudge | null;

  @Expose()
  tools: Record<string, AgentEvalToolSetting>;

  @Expose()
  createdAt: string;
}

@Exclude()
export class AgentEvalSuiteListResponseDto {
  @Expose()
  @Type(() => AgentEvalSuiteSummaryDto)
  suites: AgentEvalSuiteSummaryDto[];
}

@Exclude()
export class AgentEvalTargetToolDto {
  @Expose()
  nodeId: string;

  @Expose()
  queryId: string | null;

  @Expose()
  kind: string;

  @Expose()
  name: string;
}

@Exclude()
export class AgentEvalTargetFieldDto {
  @Expose()
  path: string;

  @Expose()
  type: string;
}

@Exclude()
export class AgentEvalTargetDto {
  @Expose()
  agentNodeId: string;

  @Expose()
  agentNodeName: string;

  @Expose()
  @Type(() => AgentEvalTargetToolDto)
  tools: AgentEvalTargetToolDto[];

  @Expose()
  @Type(() => AgentEvalTargetFieldDto)
  fields: AgentEvalTargetFieldDto[];

  @Expose()
  inputNames: string[];
}

@Exclude()
export class AgentEvalCaseDto {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  input: Record<string, unknown>;

  @Expose()
  expected: Record<string, AgentEvalExpectedField>;

  @Expose()
  stubs: Record<string, Pick<AgentEvalToolSetting, 'result'>> | null;

  @Expose()
  position: number;

  @Expose()
  updatedAt: string;
}

@Exclude()
export class AgentEvalCaseListResponseDto {
  @Expose()
  @Type(() => AgentEvalCaseDto)
  cases: AgentEvalCaseDto[];
}

@Exclude()
export class AgentEvalImportedCaseDto {
  @Expose()
  name: string;

  @Expose()
  input: Record<string, unknown>;

  @Expose()
  expected: Record<string, AgentEvalExpectedField>;
}

@Exclude()
export class AgentEvalImportErrorDto {
  @Expose()
  row: number;

  @Expose()
  message: string;
}

@Exclude()
export class AgentEvalImportResponseDto {
  @Expose()
  created: number;

  @Expose()
  @Type(() => AgentEvalImportedCaseDto)
  cases: AgentEvalImportedCaseDto[];

  @Expose()
  @Type(() => AgentEvalImportErrorDto)
  errors: AgentEvalImportErrorDto[];
}
