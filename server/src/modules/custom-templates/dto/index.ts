import { Exclude, Expose, Type } from 'class-transformer';
import { IsArray, IsBoolean, IsEnum, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { CUSTOM_TEMPLATE_VISIBILITY } from '@entities/custom_template.entity';
import { MAX_CUSTOM_TEMPLATE_NAME_LENGTH } from '../constants';

export class CreateCustomTemplateDto {
  @IsUUID()
  app_id: string;

  @IsUUID()
  version_id: string;

  @IsString()
  @MinLength(1)
  @MaxLength(MAX_CUSTOM_TEMPLATE_NAME_LENGTH)
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsEnum(CUSTOM_TEMPLATE_VISIBILITY)
  visibility: CUSTOM_TEMPLATE_VISIBILITY;

  @IsBoolean()
  include_tjdb_schema: boolean;
}

/** `visibility` and `handle` are fixed after creation, so mentions and links keep working. */
export class UpdateCustomTemplateDto {
  @IsUUID()
  app_id: string;

  @IsUUID()
  version_id: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_CUSTOM_TEMPLATE_NAME_LENGTH)
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsBoolean()
  include_tjdb_schema: boolean;
}

@Exclude()
export class CustomTemplateResponseDto {
  @Expose() id: string;
  @Expose() name: string;
  @Expose() handle: string;
  @Expose() description: string | null;
  @Expose() category: string | null;
  @Expose() visibility: CUSTOM_TEMPLATE_VISIBILITY;
  @Expose() organization_id: string;
  @Expose() created_by: string | null;
  @Expose() created_by_name: string | null;
  @Expose() source_app_id: string | null;
  @Expose() source_version_id: string | null;
  @Expose() tooljet_version: string;
  @Expose() metadata: Record<string, unknown>;
  @Expose() thumbnail: string | null;
  @Expose() can_manage: boolean;
  @Expose() created_at: Date;
  @Expose() updated_at: Date;
}

@Exclude()
export class CustomTemplateListResponseDto {
  @Expose() custom_templates: CustomTemplateResponseDto[];
}

@Exclude()
export class CustomTemplateWarningsResponseDto extends CustomTemplateResponseDto {
  /** Values in query options or JS that look like hard-coded secrets; the save still succeeded. */
  @Expose() warnings: string[];
}

export class CreateAppFromCustomTemplateDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  appName: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  dependentPlugins?: string[];

  @IsOptional()
  @IsBoolean()
  shouldAutoImportPlugin?: boolean;
}

export class CustomTemplateDefaultNameQueryDto {
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

@Exclude()
export class CustomTemplateDefaultNameResponseDto {
  @Expose() name: string;
}

@Exclude()
export class CustomTemplatePluginsResponseDto {
  @Expose() plugins_to_be_installed: unknown;
  @Expose() plugins_detail_by_id: unknown;
}

export const TEMPLATE_SOURCES = ['builtin', 'workspace', 'instance'] as const;

export class ApplyTemplateToAppDto {
  // A built-in template is identified by its folder name, a custom one by its uuid
  @IsString()
  @MinLength(1)
  template_id: string;

  @IsIn(TEMPLATE_SOURCES)
  source: (typeof TEMPLATE_SOURCES)[number];

  @IsUUID()
  app_id: string;

  @IsUUID()
  version_id: string;

  /** Required when the template replaces the current draft (git sync on); nothing changes without it */
  @IsOptional()
  @IsBoolean()
  confirm_replace?: boolean;
}

@Exclude()
export class TemplateApplyModeResponseDto {
  @Expose() mode: 'new_version' | 'replace_draft';
}

@Exclude()
export class ApplyTemplateToAppResponseDto {
  @Expose() app_id: string;
  @Expose() version_id: string;
  @Expose() mode: 'new_version' | 'replace_draft';
}

@Exclude()
export class CreatedAppSummaryDto {
  @Expose() id: string;
  @Expose() name: string;
  @Expose() codeMissing?: boolean;
}

@Exclude()
export class CreateAppFromCustomTemplateResponseDto {
  @Expose()
  @Type(() => CreatedAppSummaryDto)
  app: CreatedAppSummaryDto[];
}
