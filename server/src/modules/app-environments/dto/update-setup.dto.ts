import { Exclude, Expose, Type } from 'class-transformer';
import { ArrayNotEmpty, ArrayUnique, IsArray, IsBoolean, IsInt, Min, ValidateNested } from 'class-validator';

export class EnvironmentSetupEntryDto {
  @IsInt()
  @Min(1)
  priority: number;

  @IsBoolean()
  enabled: boolean;
}

export class UpdateEnvironmentSetupDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique((entry: EnvironmentSetupEntryDto) => entry.priority)
  @ValidateNested({ each: true })
  @Type(() => EnvironmentSetupEntryDto)
  environments: EnvironmentSetupEntryDto[];

  @IsBoolean()
  editingEnabled: boolean;
}

@Exclude()
export class EnvironmentSetupEnvironmentResponseDto {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  priority: number;

  @Expose({ name: 'is_default' })
  isDefault: boolean;

  @Expose()
  enabled: boolean;
}

@Exclude()
export class StoredEnvironmentSetupResponseDto {
  @Expose({ name: 'editing_enabled' })
  editingEnabled: boolean;

  @Expose()
  @Type(() => EnvironmentSetupEnvironmentResponseDto)
  environments: EnvironmentSetupEnvironmentResponseDto[];
}

@Exclude()
export class EffectiveEnvironmentSetupResponseDto extends StoredEnvironmentSetupResponseDto {
  @Expose({ name: 'editable_environment_id' })
  editableEnvironmentId: string | null;
}

@Exclude()
export class EnvironmentSetupResponseDto {
  @Expose()
  licensed: boolean;

  @Expose()
  @Type(() => StoredEnvironmentSetupResponseDto)
  stored: StoredEnvironmentSetupResponseDto;

  @Expose()
  @Type(() => EffectiveEnvironmentSetupResponseDto)
  effective: EffectiveEnvironmentSetupResponseDto;
  // PUT only: ToolJet database copy jobs queued for newly enabled environments (0 when copied in the request).
  @Expose({ name: 'tjdb_copy_jobs_enqueued' })
  tjdbCopyJobsEnqueued?: number;
}
