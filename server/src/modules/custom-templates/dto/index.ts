import { applyDecorators } from '@nestjs/common';
import { Exclude, Expose, Transform, Type } from 'class-transformer';
import { IsArray, IsBoolean, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';
import { MAX_CUSTOM_TEMPLATE_DESCRIPTION_LENGTH, MAX_CUSTOM_TEMPLATE_NAME_LENGTH } from '../constants';

// Trimmed, and counted in code points like the varchar column (MaxLength skips emoji variation selectors)
const TemplateName = () =>
  applyDecorators(
    Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)),
    IsString(),
    Matches(new RegExp(`^[\\s\\S]{1,${MAX_CUSTOM_TEMPLATE_NAME_LENGTH}}$`, 'u'), {
      message: `name must be between 1 and ${MAX_CUSTOM_TEMPLATE_NAME_LENGTH} characters`,
    })
  );

export class CreateCustomTemplateDto {
  @IsUUID()
  app_id: string;

  @IsUUID()
  version_id: string;

  @TemplateName()
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_CUSTOM_TEMPLATE_DESCRIPTION_LENGTH)
  description?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsBoolean()
  include_tjdb_schema: boolean;
}

/** `handle` is fixed after creation, so mentions and links keep working. */
export class UpdateCustomTemplateDto {
  @IsUUID()
  app_id: string;

  @IsUUID()
  version_id: string;

  @IsOptional()
  @TemplateName()
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_CUSTOM_TEMPLATE_DESCRIPTION_LENGTH)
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
  @Expose() organization_id: string;
  @Expose() created_by: string | null;
  @Expose() created_by_name: string | null;
  @Expose() updated_by_name: string | null;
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
  @Matches(/^[^/\\]*$/, { message: "Name should not contain '/' or '\\'" })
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

export const TEMPLATE_SOURCES = ['builtin', 'workspace'] as const;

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
