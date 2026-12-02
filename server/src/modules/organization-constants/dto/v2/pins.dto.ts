import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsEnum, IsIn, IsUUID } from 'class-validator';
import { ConstantListSort, OrganizationConstantType } from '../../constants';

// Pins are per tab, so every request names the type it applies to.
const PINNABLE_TYPES = [OrganizationConstantType.GLOBAL, OrganizationConstantType.SECRET];

export class CreatePinsDto {
  @IsIn(PINNABLE_TYPES)
  type: OrganizationConstantType.GLOBAL | OrganizationConstantType.SECRET;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  constant_ids: string[];

  // The sort the user sees; a new pin is placed among the existing pins by it.
  @IsEnum(ConstantListSort)
  sort: ConstantListSort;
}

export class ReorderPinsDto {
  @IsIn(PINNABLE_TYPES)
  type: OrganizationConstantType.GLOBAL | OrganizationConstantType.SECRET;

  @IsArray()
  @ArrayMaxSize(500)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  constant_ids: string[];
}

export class UnpinParamsDto {
  @IsUUID()
  constant_id: string;
}
