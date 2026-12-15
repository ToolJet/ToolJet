import { DASHBOARD_SORTS, DashboardSort } from '@modules/apps/dashboard/sort';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsOptional,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { APP_TYPES } from '@modules/apps/constants';
import { PinKind } from '../queries';

const PIN_KINDS: PinKind[] = ['app', 'folder'];

export class BranchQueryDto {
  @IsOptional()
  @IsUUID()
  branch_id?: string;
}

export class CreatePinsDto extends BranchQueryDto {
  @IsOptional()
  @IsIn(DASHBOARD_SORTS)
  sort?: DashboardSort;

  @IsIn(PIN_KINDS)
  resource_type: PinKind;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  resource_ids: string[];
}

export class UnpinParamsDto {
  @IsIn(PIN_KINDS)
  resource_type: PinKind;

  @IsUUID()
  resource_id: string;
}

// Either the listed ids, or `all` pins of this resource type (and app type) for the caller on the branch.
export class BulkUnpinDto extends BranchQueryDto {
  @IsIn(PIN_KINDS)
  resource_type: PinKind;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  resource_ids?: string[];

  @IsOptional()
  @IsBoolean()
  all?: boolean;

  // Pins of every app type share one table, so `all` needs the type of the dashboard it is sent from.
  @IsOptional()
  @IsEnum(APP_TYPES)
  type?: APP_TYPES;
}

export class PinRefDto {
  @IsIn(PIN_KINDS)
  resource_type: PinKind;

  @IsUUID()
  resource_id: string;
}

export class ReorderPinsDto extends BranchQueryDto {
  @IsEnum(APP_TYPES)
  type: APP_TYPES;

  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => PinRefDto)
  items: PinRefDto[];
}
