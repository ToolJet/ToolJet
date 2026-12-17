import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { ConstantListSort, ConstantSource, ConstantUsedInFilter, OrganizationConstantType } from '../../constants';

// Accepts `source=workspace,env` as well as a repeated `source=workspace&source=env`.
const splitCommaList = ({ value }: { value: unknown }): unknown =>
  value === undefined
    ? value
    : ([] as unknown[])
        .concat(value)
        .flatMap((entry) => String(entry).split(','))
        .map((entry) => entry.trim())
        .filter(Boolean);

export class ListConstantsQueryDto {
  @IsUUID()
  environment_id: string;

  // The active tab: the list returns this type and only counts the other.
  @IsIn([OrganizationConstantType.GLOBAL, OrganizationConstantType.SECRET])
  type: OrganizationConstantType.GLOBAL | OrganizationConstantType.SECRET;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(50)
  search?: string;

  @IsOptional()
  @Transform(splitCommaList)
  @ArrayNotEmpty()
  @IsEnum(ConstantSource, { each: true })
  source: ConstantSource[] = [ConstantSource.WORKSPACE, ConstantSource.ENV];

  // `.env` constants pinned on the caller's device, in order: ids such as `env:Global:API_URL`. They have no
  // database row, so the device is the only place that knows them. Keys matching no row are ignored.
  @IsOptional()
  @Transform(splitCommaList)
  @ArrayMaxSize(500)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  local_pins: string[] = [];

  // Keeps constants with (`used`) or without (`unused`) dependents. `.env` constants match neither.
  @IsOptional()
  @IsIn(['used', 'unused'])
  used_in?: ConstantUsedInFilter;

  // The branch whose apps count toward `used_in_count`; the workspace default branch when absent.
  @IsOptional()
  @IsUUID()
  branch_id?: string;

  @IsOptional()
  @IsEnum(ConstantListSort)
  sort: ConstantListSort = ConstantListSort.MODIFIED_DESC;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  per_page: number = 50;
}
