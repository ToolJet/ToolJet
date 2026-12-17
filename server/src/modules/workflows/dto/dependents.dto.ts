import { Exclude, Expose, Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';

export const WORKFLOW_DEPENDENT_TYPES = ['app', 'module', 'workflow'] as const;
export type WorkflowDependentType = (typeof WORKFLOW_DEPENDENT_TYPES)[number];

const trimmed = ({ value }) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

export class ListWorkflowDependentsQueryDto {
  @IsOptional()
  @IsUUID()
  branch_id?: string;

  // Without a branch_id, `scope=all` lists every branch (what a delete with no branch checks).
  @IsOptional()
  @IsIn(['all'])
  scope?: 'all';

  // A version name. A consumer that follows the released version matches the released version's name.
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @Length(1, 200)
  version?: string;

  @IsOptional()
  @IsIn(WORKFLOW_DEPENDENT_TYPES)
  type?: WorkflowDependentType;

  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @Length(1, 100)
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  page_size = 50;
}

@Exclude()
export class WorkflowDependentOwnerDto {
  @Expose() id: string;
  @Expose() name: string;
}

@Exclude()
export class WorkflowDependentUsesVersionDto {
  @Expose() kind: 'version' | 'draft' | 'released-floating';
  // The version name; for `released-floating` the released version's name, null while nothing is released.
  @Expose() name: string | null;
}

@Exclude()
export class WorkflowDependentItemDto {
  @Expose() id: string;
  @Expose() slug: string;
  @Expose() name: string;
  @Expose() type: WorkflowDependentType;
  // Under scope=all: the default branch if the app is on it, else its lowest branch id.
  @Expose() branch_id: string;
  // Null when the owner is unknown or the user no longer exists.
  @Expose() @Type(() => WorkflowDependentOwnerDto) owner: WorkflowDependentOwnerDto | null;
  @Expose() has_access: boolean;
  @Expose() in_released_version: boolean;
  @Expose() @Type(() => WorkflowDependentUsesVersionDto) uses_version: WorkflowDependentUsesVersionDto;
}

@Exclude()
export class WorkflowVersionOptionDto {
  @Expose() version: string;
  @Expose() released: boolean;
  @Expose() count: number;
}

@Exclude()
export class WorkflowDependentsResourceDto {
  @Expose() id: string;
  @Expose() name: string;
}

@Exclude()
export class WorkflowDependentsSummaryDto {
  @Expose() total: number;
  @Expose() versions: number;
  @Expose() unhydrated: number;
  @Expose() schedules: number;
  @Expose() webhooks: number;
}

@Exclude()
export class ListWorkflowDependentsResponseDto {
  @Expose() @Type(() => WorkflowDependentsResourceDto) resource: WorkflowDependentsResourceDto;
  @Expose() @Type(() => WorkflowDependentsSummaryDto) summary: WorkflowDependentsSummaryDto;
  @Expose() @Type(() => WorkflowVersionOptionDto) version_options: WorkflowVersionOptionDto[];
  @Expose() @Type(() => WorkflowDependentItemDto) items: WorkflowDependentItemDto[];
  @Expose() page: number;
  @Expose() page_size: number;
}
