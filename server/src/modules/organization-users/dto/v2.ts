import { applyDecorators } from '@nestjs/common';
import { Exclude, Expose, plainToInstance, Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { User } from '@entities/user.entity';
import { OrganizationUser } from '@entities/organization_user.entity';
import { GroupPermissions } from '@entities/group_permissions.entity';
import { USER_ROLE } from '@modules/group-permissions/constants';
import { WORKSPACE_USER_STATUS } from '@modules/users/constants/lifecycle';
import { PaginationV2ResponseDto, UserDetailKeyValueDto } from '@modules/external-apis/dto';
import { NewPasswordField } from '@modules/users/dto';
import { lowercaseString, sanitizeInput } from '@helpers/utils.helper';
import { MAX_WORKSPACE_USERS_BULK_ENTRIES } from '../constants';
import { InviteNewUserDto } from './invite-new-user.dto';

const UserDetailsField = () =>
  applyDecorators(
    IsOptional(),
    IsArray(),
    ArrayUnique((detail: UserDetailKeyValueDto) => detail?.key, { message: 'userDetails keys must be unique' }),
    ValidateNested({ each: true }),
    Type(() => UserDetailKeyValueDto)
  );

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

export class ListWorkspaceUsersV2QueryDto extends PageV2QueryDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsEnum(WORKSPACE_USER_STATUS)
  status?: WORKSPACE_USER_STATUS;

  @IsOptional()
  @IsEnum(USER_ROLE)
  role?: USER_ROLE;
}

export class ListWorkspaceUserGroupsV2QueryDto extends PageV2QueryDto {}

export class CreateWorkspaceUserV2Dto {
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? sanitizeInput(value.trim()) : value))
  @IsNotEmpty()
  name: string;

  @IsEmail()
  @Transform(({ value }) => lowercaseString(value))
  @MaxLength(99, { message: 'Invalid email' })
  email: string;

  @NewPasswordField()
  password: string;

  @IsEnum(USER_ROLE)
  role: USER_ROLE;

  @UserDetailsField()
  userDetails?: UserDetailKeyValueDto[];
}

export class UpdateWorkspaceUserV2Dto {
  @IsOptional()
  @IsEnum(USER_ROLE)
  role?: USER_ROLE;

  @UserDetailsField()
  userDetails?: UserDetailKeyValueDto[];
}

export class BulkUpdateWorkspaceUserEntryV2Dto extends UpdateWorkspaceUserV2Dto {
  // A user id or email, as in the path of PATCH /users/:userIdentifier. A missing one fails only its entry.
  @IsOptional()
  @IsString()
  id?: string;
}

export class BulkUpdateWorkspaceUsersV2Dto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_WORKSPACE_USERS_BULK_ENTRIES)
  @ValidateNested({ each: true })
  @Type(() => BulkUpdateWorkspaceUserEntryV2Dto)
  users: BulkUpdateWorkspaceUserEntryV2Dto[];
}

@Exclude()
export class WorkspaceUserDetailV2ResponseDto {
  @Expose()
  key: string;

  @Expose()
  value: unknown;
}

@Exclude()
export class WorkspaceUserV2ResponseDto {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  email: string;

  @Expose()
  role: string | null;

  @Expose()
  status: string;

  @Expose()
  @Type(() => WorkspaceUserDetailV2ResponseDto)
  userDetails: WorkspaceUserDetailV2ResponseDto[];
}

@Exclude()
export class ListWorkspaceUsersV2ResponseDto {
  @Expose()
  @Type(() => WorkspaceUserV2ResponseDto)
  data: WorkspaceUserV2ResponseDto[];

  @Expose()
  @Type(() => PaginationV2ResponseDto)
  pagination: PaginationV2ResponseDto;
}

@Exclude()
export class WorkspaceUserGroupV2ResponseDto {
  @Expose()
  id: string;

  @Expose()
  name: string;
}

@Exclude()
export class ListWorkspaceUserGroupsV2ResponseDto {
  @Expose()
  @Type(() => WorkspaceUserGroupV2ResponseDto)
  data: WorkspaceUserGroupV2ResponseDto[];

  @Expose()
  @Type(() => PaginationV2ResponseDto)
  pagination: PaginationV2ResponseDto;
}

@Exclude()
export class BulkCreateErrorV2ResponseDto {
  @Expose()
  index: number;

  @Expose()
  email: string | null;

  @Expose()
  code: string;

  @Expose()
  message: string;
}

@Exclude()
export class BulkUpdateErrorV2ResponseDto {
  @Expose()
  index: number;

  @Expose()
  id: string | null;

  @Expose()
  code: string;

  @Expose()
  message: string;
}

@Exclude()
export class BulkCreateWorkspaceUsersV2ResponseDto {
  @Expose()
  @Type(() => WorkspaceUserV2ResponseDto)
  created: WorkspaceUserV2ResponseDto[];

  @Expose()
  @Type(() => BulkCreateErrorV2ResponseDto)
  errors: BulkCreateErrorV2ResponseDto[];
}

@Exclude()
export class BulkUpdateWorkspaceUsersV2ResponseDto {
  @Expose()
  @Type(() => WorkspaceUserV2ResponseDto)
  updated: WorkspaceUserV2ResponseDto[];

  @Expose()
  @Type(() => BulkUpdateErrorV2ResponseDto)
  errors: BulkUpdateErrorV2ResponseDto[];
}

export const toUserMetadata = (userDetails: UserDetailKeyValueDto[]): Record<string, string> =>
  Object.fromEntries(userDetails.map(({ key, value }) => [key, value]));

export const splitUserName = (name: string): { firstName: string; lastName: string } => {
  const [firstName, ...rest] = name.trim().split(/\s+/);
  return { firstName, lastName: rest.join(' ') };
};

// Runs the v2 body through the dashboard's invite DTO, so its transforms and limits apply.
export const toInviteNewUserDto = (dto: CreateWorkspaceUserV2Dto): InviteNewUserDto =>
  plainToInstance(InviteNewUserDto, {
    ...splitUserName(dto.name),
    email: dto.email,
    role: dto.role,
    ...(dto.userDetails?.length && { userMetadata: toUserMetadata(dto.userDetails) }),
  });

// `status` is the membership's: it says whether the user can use this workspace.
export const toWorkspaceUserV2Response = (
  user: User,
  organizationUser: OrganizationUser,
  role: GroupPermissions | string | null,
  metadata: Record<string, unknown>
): WorkspaceUserV2ResponseDto =>
  plainToInstance(WorkspaceUserV2ResponseDto, {
    id: user.id,
    name: [user.firstName, user.lastName].filter(Boolean).join(' '),
    email: user.email,
    role: typeof role === 'string' || role === null ? role : role.name,
    status: organizationUser.status,
    userDetails: Object.entries(metadata ?? {}).map(([key, value]) => ({ key, value })),
  });
