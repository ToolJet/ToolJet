import { User } from '@entities/user.entity';
import { Exclude, Expose, Transform, Type } from 'class-transformer';
import { IsString, IsNotEmpty, IsBoolean, IsOptional, IsArray } from 'class-validator';

export class CreateGroupPermissionDto {
  @IsString()
  @Transform(({ value }) => value.trim())
  @IsNotEmpty()
  name: string;
}

export class UpdateGroupPermissionDto {
  @IsString()
  @Transform(({ value }) => value.trim())
  @IsOptional()
  name: string;

  @IsBoolean()
  @IsOptional()
  appCreate: boolean;

  @IsBoolean()
  @IsOptional()
  appDelete: boolean;

  @IsBoolean()
  @IsOptional()
  folderCreate: boolean;

  @IsBoolean()
  @IsOptional()
  folderDelete: boolean;

  @IsBoolean()
  @IsOptional()
  moduleCreate: boolean;

  @IsBoolean()
  @IsOptional()
  moduleDelete: boolean;

  @IsBoolean()
  @IsOptional()
  workflowFolderCreate: boolean;

  @IsBoolean()
  @IsOptional()
  workflowFolderDelete: boolean;

  @IsBoolean()
  @IsOptional()
  moduleFolderCreate: boolean;

  @IsBoolean()
  @IsOptional()
  moduleFolderDelete: boolean;

  @IsBoolean()
  @IsOptional()
  dataSourceFolderCreate: boolean;

  @IsBoolean()
  @IsOptional()
  dataSourceFolderDelete: boolean;

  @IsBoolean()
  @IsOptional()
  orgConstantCRUD: boolean;

  @IsBoolean()
  @IsOptional()
  tjdbCRUD: boolean;

  @IsBoolean()
  @IsOptional()
  tjdbCreate: boolean;

  @IsBoolean()
  @IsOptional()
  tjdbDelete: boolean;

  @IsBoolean()
  @IsOptional()
  workflowCreate: boolean;

  @IsBoolean()
  @IsOptional()
  workflowDelete: boolean;

  @IsBoolean()
  @IsOptional()
  dataSourceCreate: boolean;

  @IsBoolean()
  @IsOptional()
  dataSourceDelete: boolean;

  @IsBoolean()
  @IsOptional()
  appPromote: boolean;

  @IsBoolean()
  @IsOptional()
  appRelease: boolean;

  @IsBoolean()
  @IsOptional()
  patCreate: boolean;

  @IsBoolean()
  @IsOptional()
  patRevoke: boolean;

  @IsBoolean()
  @IsOptional()
  allowRoleChange: boolean;
}

export class AddGroupUserDto {
  @IsNotEmpty()
  @IsArray()
  @IsString({ each: true })
  userIds: string[];

  @IsString()
  @IsNotEmpty()
  groupId: string;

  @IsBoolean()
  @IsOptional()
  allowRoleChange?: boolean;

  @IsOptional()
  @IsArray()
  endUsers?: User[];
}

export class DuplicateGroupDtoBase {
  @IsBoolean()
  addPermission: boolean;

  @IsBoolean()
  addApps: boolean;

  @IsBoolean()
  addUsers: boolean;
}

export class DuplicateGroupDto extends DuplicateGroupDtoBase {
  @IsBoolean()
  addDataSource: boolean;

  @IsBoolean()
  @IsOptional()
  addWorkflows: boolean;

  @IsBoolean()
  @IsOptional()
  addFolders: boolean;

  @IsBoolean()
  @IsOptional()
  addGroupAdmins?: boolean;

  @IsBoolean()
  @IsOptional()
  addModules: boolean;

  @IsBoolean()
  @IsOptional()
  addWorkflowFolders?: boolean;

  @IsBoolean()
  @IsOptional()
  addModuleFolders?: boolean;

  // Older clients don't send it; their ToolJet Database row follows addDataSource.
  @IsBoolean()
  @IsOptional()
  addTooljetDb?: boolean;
}

@Exclude()
export class GroupUserMemberDto {
  @Expose()
  id: string;

  @Expose()
  email: string;

  @Expose()
  firstName: string;

  @Expose()
  lastName: string;

  @Expose()
  avatarId: string;
}

@Exclude()
export class GroupUserResponseDto {
  @Expose()
  id: string;

  @Expose()
  userId: string;

  @Expose()
  groupId: string;

  @Expose()
  @Type(() => GroupUserMemberDto)
  user: GroupUserMemberDto;
}
