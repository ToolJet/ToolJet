import { Exclude, Expose, plainToInstance, Transform, Type } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, Min } from 'class-validator';
import { User } from '@entities/user.entity';
import { OrganizationUser } from '@entities/organization_user.entity';
import { USER_STATUS } from '@modules/users/constants/lifecycle';
import { PaginationV2ResponseDto } from '@modules/external-apis/dto';
import { sanitizeInput } from '@helpers/utils.helper';
import { NewPasswordField } from '.';

class PageV2QueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  per_page?: number = 20;
}

export class ListUsersV2QueryDto extends PageV2QueryDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsEnum(USER_STATUS)
  status?: USER_STATUS;
}

export class ListUserWorkspacesV2QueryDto extends PageV2QueryDto {}

export class UpdateUserV2Dto {
  @IsOptional()
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? sanitizeInput(value.trim()) : value))
  @IsNotEmpty()
  name?: string;

  // Archived and active are the only states a caller can set; invited and verified follow the invite flow.
  @IsOptional()
  @IsIn([USER_STATUS.ACTIVE, USER_STATUS.ARCHIVED])
  status?: USER_STATUS.ACTIVE | USER_STATUS.ARCHIVED;

  @IsOptional()
  @NewPasswordField()
  password?: string;
}

@Exclude()
export class UserV2ResponseDto {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  email: string;

  @Expose()
  status: string;
}

@Exclude()
export class ListUsersV2ResponseDto {
  @Expose()
  @Type(() => UserV2ResponseDto)
  data: UserV2ResponseDto[];

  @Expose()
  @Type(() => PaginationV2ResponseDto)
  pagination: PaginationV2ResponseDto;
}

@Exclude()
export class UserWorkspaceV2ResponseDto {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  slug: string;

  @Expose()
  status: string;

  @Expose()
  default: boolean;
}

@Exclude()
export class ListUserWorkspacesV2ResponseDto {
  @Expose()
  @Type(() => UserWorkspaceV2ResponseDto)
  data: UserWorkspaceV2ResponseDto[];

  @Expose()
  @Type(() => PaginationV2ResponseDto)
  pagination: PaginationV2ResponseDto;
}

export const toUserV2Response = (user: User): UserV2ResponseDto =>
  plainToInstance(UserV2ResponseDto, {
    id: user.id,
    name: [user.firstName, user.lastName].filter(Boolean).join(' '),
    email: user.email,
    status: user.status,
  });

// The membership's status, not the workspace's: it says whether the user can use that workspace.
export const toUserWorkspaceV2Response = (organizationUser: OrganizationUser): UserWorkspaceV2ResponseDto =>
  plainToInstance(UserWorkspaceV2ResponseDto, {
    id: organizationUser.organization.id,
    name: organizationUser.organization.name,
    slug: organizationUser.organization.slug,
    status: organizationUser.status,
    default: organizationUser.organization.isDefault,
  });
