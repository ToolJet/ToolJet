import { IsUUID, IsEnum, IsArray, IsString, IsOptional, IsIn, ValidateIf } from 'class-validator';
import { Exclude, Expose, Type } from 'class-transformer';
import { PAGE_PERMISSION_TYPE } from '../constants';
import { WORKSPACE_USER_STATUS } from '@modules/users/constants/lifecycle';

export class CreatePermissionDto {
  @IsUUID(4)
  @IsOptional()
  id: string;

  @IsEnum(PAGE_PERMISSION_TYPE)
  type: PAGE_PERMISSION_TYPE;

  @ValidateIf((o) => o.type === PAGE_PERMISSION_TYPE.SINGLE)
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  @Type(() => String)
  users?: string[];

  @ValidateIf((o) => o.type === PAGE_PERMISSION_TYPE.GROUP)
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  @Type(() => String)
  groups?: string[];
}

// `status=active` leaves out invited members. View as asks for it: it can only simulate active
// members. Permission rules may still name invited members, so the default keeps them.
export class FetchAppPermissionUsersQueryDto {
  @IsOptional()
  @IsIn([WORKSPACE_USER_STATUS.ACTIVE])
  status?: WORKSPACE_USER_STATUS.ACTIVE;
}

export interface FetchAppPermissionUsersOptions {
  activeOnly?: boolean;
}

@Exclude()
export class AppPermissionUserResponseDto {
  @Expose()
  id: string;

  @Expose()
  firstName: string;

  @Expose()
  lastName: string;

  @Expose()
  email: string;
}
