import { Exclude, Expose, Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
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
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import type { AgentEvalJudge, AgentEvalToolSetting } from '@entities/agent_eval_suite.entity';
import type { AgentEvalExpectedField } from '@entities/agent_eval_case.entity';
import type { AgentEvalRunStatus, AgentEvalVariantTotals } from '@entities/agent_eval_run.entity';
import type { AgentEvalFieldScore, AgentEvalResultStatus } from '@entities/agent_eval_result.entity';

export const AGENT_EVAL_SUITE_NAME_MAX = 100;
export const AGENT_EVAL_CASE_NAME_MAX = 200;
export const AGENT_EVAL_IMPORT_TEXT_MAX = 2_000_000;
export const AGENT_EVAL_MAX_VARIANTS = 3;
export const AGENT_EVAL_PROMPT_MAX = 20_000;

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

// Like @IsOptional, but only for a missing field: an explicit null still has to pass the field's checks (400).
const IsOmittable = () => ValidateIf((_: unknown, value: unknown) => value !== undefined);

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
  @IsOmittable()
  @IsObject()
  tools?: Record<string, AgentEvalToolSetting>;
}

export class UpdateAgentEvalSuiteDto {
  @IsOmittable()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(AGENT_EVAL_SUITE_NAME_MAX)
  name?: string;

  @IsOmittable()
  @IsUUID()
  workflowId?: string;

  @IsOmittable()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  agentNodeId?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => AgentEvalJudgeDto)
  judge?: AgentEvalJudge | null;

  @IsOmittable()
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
  @IsOmittable()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(AGENT_EVAL_CASE_NAME_MAX)
  name?: string;

  @IsOmittable()
  @IsObject()
  input?: Record<string, unknown>;

  @IsOmittable()
  @IsObject()
  expected?: Record<string, AgentEvalExpectedField>;

  @IsOptional()
  @IsObject()
  stubs?: Record<string, Pick<AgentEvalToolSetting, 'result'>> | null;

  @IsOmittable()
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

  @Expose()
  systemPrompt: string;

  @Expose()
  userPrompt: string;
}

@Exclude()
export class AgentEvalAgentNodeDto {
  @Expose()
  id: string;

  @Expose()
  name: string;
}

@Exclude()
export class AgentEvalWorkflowAgentNodesDto {
  @Expose()
  @Type(() => AgentEvalAgentNodeDto)
  agentNodes: AgentEvalAgentNodeDto[];
}

@Exclude()
export class AgentEvalModelSourceDto {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  kind: string;
}

@Exclude()
export class AgentEvalModelSourcesDto {
  @Expose()
  @Type(() => AgentEvalModelSourceDto)
  dataSources: AgentEvalModelSourceDto[];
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

export class AgentEvalVariantModelDto {
  @IsUUID()
  dataSourceId: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  model: string;
}

export class AgentEvalVariantDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  label: string;

  @IsOmittable()
  @IsString()
  @MaxLength(AGENT_EVAL_PROMPT_MAX)
  systemPrompt?: string;

  @IsOmittable()
  @IsString()
  @MaxLength(AGENT_EVAL_PROMPT_MAX)
  userPrompt?: string;

  @IsOmittable()
  @ValidateNested()
  @Type(() => AgentEvalVariantModelDto)
  model?: AgentEvalVariantModelDto;
}

export class StartAgentEvalRunDto {
  // The count is checked in the service so the message can name the limit.
  @IsOmittable()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => AgentEvalVariantDto)
  variants?: AgentEvalVariantDto[];
}

@Exclude()
export class AgentEvalRunVariantDto {
  @Expose()
  label: string;

  @Expose()
  systemPrompt?: string;

  @Expose()
  userPrompt?: string;

  @Expose()
  model?: { dataSourceId: string; model: string };
}

@Exclude()
export class AgentEvalRunSummaryDto {
  @Expose()
  id: string;

  @Expose()
  status: AgentEvalRunStatus;

  @Expose()
  @Type(() => AgentEvalRunVariantDto)
  variants: AgentEvalRunVariantDto[];

  @Expose()
  totals: AgentEvalVariantTotals[] | null;

  @Expose()
  doneCount: number;

  @Expose()
  totalCount: number;

  @Expose()
  error: string | null;

  @Expose()
  @Type(() => AgentEvalAuthorDto)
  startedBy: AgentEvalAuthorDto | null;

  @Expose()
  createdAt: string;

  @Expose()
  finishedAt: string | null;
}

@Exclude()
export class AgentEvalResultDto {
  @Expose()
  id: string;

  @Expose()
  caseId: string | null;

  @Expose()
  caseName: string;

  @Expose()
  variantIndex: number;

  @Expose()
  status: AgentEvalResultStatus;

  @Expose()
  output: unknown;

  @Expose()
  fields: AgentEvalFieldScore[];

  @Expose()
  score: number | null;

  @Expose()
  usage: Record<string, unknown> | null;

  @Expose()
  steps: unknown[] | null;

  @Expose()
  error: string | null;

  @Expose()
  durationMs: number | null;
}

@Exclude()
export class AgentEvalRunDto extends AgentEvalRunSummaryDto {
  @Expose()
  @Type(() => AgentEvalResultDto)
  results: AgentEvalResultDto[];
}

@Exclude()
export class AgentEvalRunListResponseDto {
  @Expose()
  @Type(() => AgentEvalRunSummaryDto)
  runs: AgentEvalRunSummaryDto[];
}
