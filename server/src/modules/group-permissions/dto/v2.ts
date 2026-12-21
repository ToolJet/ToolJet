import { Exclude, Expose, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { GranularPermissions } from '@entities/granular_permissions.entity';
import { GroupPermissions } from '@entities/group_permissions.entity';
import { User } from '@entities/user.entity';
import { PaginationV2ResponseDto } from '@modules/external-apis/dto';
import { MAX_GROUP_USERS_BULK_ENTRIES, ResourceType } from '../constants';
import { GroupNameField, UpdateGroupPermissionDto } from '.';

export const GROUP_ENVIRONMENTS_V2 = ['development', 'staging', 'production', 'release'] as const;
export type GroupEnvironmentV2 = (typeof GROUP_ENVIRONMENTS_V2)[number];

export const GRANULAR_TYPES_V2 = [ResourceType.APP, ResourceType.DATA_SOURCE, ResourceType.WORKFLOWS] as const;
export type GranularTypeV2 = (typeof GRANULAR_TYPES_V2)[number];

// Spec flag name → group_permissions column(s). `folder` covers both folder columns, as the dashboard's toggle does.
export const GROUP_FLAG_COLUMNS_V2 = {
  apps_create: ['appCreate'],
  apps_delete: ['appDelete'],
  apps_promote: ['appPromote'],
  apps_release: ['appRelease'],
  workflows_create: ['workflowCreate'],
  workflows_delete: ['workflowDelete'],
  datasources_create: ['dataSourceCreate'],
  datasources_delete: ['dataSourceDelete'],
  folder: ['folderCreate', 'folderDelete'],
  workspace_constants: ['orgConstantCRUD'],
} as const satisfies Record<string, readonly (keyof GroupPermissions)[]>;
export type GroupFlagV2 = keyof typeof GROUP_FLAG_COLUMNS_V2;
type GroupFlagColumnV2 = (typeof GROUP_FLAG_COLUMNS_V2)[GroupFlagV2][number];
export const GROUP_FLAGS_V2 = Object.keys(GROUP_FLAG_COLUMNS_V2) as GroupFlagV2[];

export class GroupFlagsV2Dto {
  @IsOptional() @IsBoolean() apps_create?: boolean;
  @IsOptional() @IsBoolean() apps_delete?: boolean;
  @IsOptional() @IsBoolean() apps_promote?: boolean;
  @IsOptional() @IsBoolean() apps_release?: boolean;
  @IsOptional() @IsBoolean() workflows_create?: boolean;
  @IsOptional() @IsBoolean() workflows_delete?: boolean;
  @IsOptional() @IsBoolean() datasources_create?: boolean;
  @IsOptional() @IsBoolean() datasources_delete?: boolean;
  @IsOptional() @IsBoolean() folder?: boolean;
  @IsOptional() @IsBoolean() workspace_constants?: boolean;
}

// One shape for the three types; flags that don't belong to an entry's type are ignored.
export class GranularPermissionFlagsV2Dto {
  @IsOptional() @IsBoolean() canEdit?: boolean;
  @IsOptional() @IsBoolean() hideFromDashboard?: boolean;
  @IsOptional() @IsBoolean() canConfigure?: boolean;
  @IsOptional() @IsBoolean() canBuild?: boolean;

  @IsOptional()
  @IsArray()
  @IsIn(GROUP_ENVIRONMENTS_V2, { each: true })
  environments?: GroupEnvironmentV2[];
}

export class GranularPermissionV2Dto {
  @IsIn(GRANULAR_TYPES_V2)
  type: GranularTypeV2;

  @IsBoolean()
  applyToAll: boolean;

  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  resources?: string[];

  @IsOptional()
  @ValidateNested()
  @Type(() => GranularPermissionFlagsV2Dto)
  permissions?: GranularPermissionFlagsV2Dto;
}

export class CreateGroupV2Dto {
  @GroupNameField()
  name: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => GroupFlagsV2Dto)
  permissions?: GroupFlagsV2Dto;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => GranularPermissionV2Dto)
  granularPermissions?: GranularPermissionV2Dto[];
}

export class UpdateGroupV2Dto {
  @IsOptional()
  @GroupNameField()
  name?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => GroupFlagsV2Dto)
  permissions?: GroupFlagsV2Dto;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => GranularPermissionV2Dto)
  granularPermissions?: GranularPermissionV2Dto[];
}

export class ListGroupsV2QueryDto {
  @IsOptional()
  @IsString()
  search?: string;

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

export class ListGroupUsersV2QueryDto extends ListGroupsV2QueryDto {}

export class AddGroupUserV2Dto {
  @IsString()
  user_identifier: string;
}

export class BulkAddGroupUsersV2Dto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(MAX_GROUP_USERS_BULK_ENTRIES)
  @IsString({ each: true })
  user_identifiers: string[];
}

@Exclude()
export class GroupFlagsV2ResponseDto {
  @Expose() apps_create: boolean;
  @Expose() apps_delete: boolean;
  @Expose() apps_promote: boolean;
  @Expose() apps_release: boolean;
  @Expose() workflows_create: boolean;
  @Expose() workflows_delete: boolean;
  @Expose() datasources_create: boolean;
  @Expose() datasources_delete: boolean;
  @Expose() folder: boolean;
  @Expose() workspace_constants: boolean;
}

@Exclude()
export class GranularPermissionFlagsV2ResponseDto {
  @Expose() canEdit?: boolean;
  @Expose() hideFromDashboard?: boolean;
  @Expose() canConfigure?: boolean;
  @Expose() canBuild?: boolean;
  @Expose() environments: GroupEnvironmentV2[];
}

@Exclude()
export class GranularPermissionV2ResponseDto {
  @Expose() id: string;
  @Expose() type: GranularTypeV2;
  @Expose() applyToAll: boolean;
  @Expose() resources: string[];

  @Expose()
  @Type(() => GranularPermissionFlagsV2ResponseDto)
  permissions: GranularPermissionFlagsV2ResponseDto;
}

@Exclude()
export class GroupV2ResponseDto {
  @Expose() id: string;
  @Expose() name: string;

  @Expose()
  @Type(() => GroupFlagsV2ResponseDto)
  permissions: GroupFlagsV2ResponseDto;

  @Expose()
  @Type(() => GranularPermissionV2ResponseDto)
  granularPermissions: GranularPermissionV2ResponseDto[];
}

@Exclude()
export class ListGroupsV2ResponseDto {
  @Expose()
  @Type(() => GroupV2ResponseDto)
  data: GroupV2ResponseDto[];

  @Expose()
  @Type(() => PaginationV2ResponseDto)
  pagination: PaginationV2ResponseDto;
}

@Exclude()
export class GroupUserV2ResponseDto {
  @Expose() id: string;
  @Expose() name: string;
  @Expose() email: string;
  @Expose() status: string;
}

@Exclude()
export class ListGroupUsersV2ResponseDto {
  @Expose()
  @Type(() => GroupUserV2ResponseDto)
  data: GroupUserV2ResponseDto[];

  @Expose()
  @Type(() => PaginationV2ResponseDto)
  pagination: PaginationV2ResponseDto;
}

@Exclude()
export class BulkAddGroupUserErrorV2ResponseDto {
  @Expose() index: number;
  @Expose() user_identifier: string;
  @Expose() code: string;
  @Expose() message: string;
}

@Exclude()
export class BulkAddGroupUsersV2ResponseDto {
  @Expose()
  @Type(() => GroupUserV2ResponseDto)
  added: GroupUserV2ResponseDto[];

  @Expose()
  @Type(() => BulkAddGroupUserErrorV2ResponseDto)
  errors: BulkAddGroupUserErrorV2ResponseDto[];
}

/** The v2 flags a group's columns spell; `folder` is on only when both folder columns are. */
export const toGroupFlagsV2 = (group: GroupPermissions): GroupFlagsV2ResponseDto =>
  Object.assign(
    new GroupFlagsV2ResponseDto(),
    Object.fromEntries(
      GROUP_FLAGS_V2.map((flag) => [flag, GROUP_FLAG_COLUMNS_V2[flag].every((column) => group[column] === true)])
    )
  );

/** The columns to write for the flags a request sets; flags it leaves out are left out. */
export const toGroupColumnsV2 = (flags: GroupFlagsV2Dto | undefined): Partial<UpdateGroupPermissionDto> => {
  const columns: Partial<Record<GroupFlagColumnV2, boolean>> = {};
  for (const flag of GROUP_FLAGS_V2) {
    const value = flags?.[flag];
    if (typeof value !== 'boolean') continue;
    for (const column of GROUP_FLAG_COLUMNS_V2[flag]) columns[column] = value;
  }
  return columns;
};

const ALL_ENVIRONMENTS: GroupEnvironmentV2[] = [...GROUP_ENVIRONMENTS_V2];

const appEnvironments = (permission: GranularPermissions['appsGroupPermissions']): GroupEnvironmentV2[] =>
  [
    permission.canAccessDevelopment && 'development',
    permission.canAccessStaging && 'staging',
    permission.canAccessProduction && 'production',
    permission.canAccessReleased && 'release',
  ].filter((environment): environment is GroupEnvironmentV2 => !!environment);

const isGranularTypeV2 = (type: string): type is GranularTypeV2 =>
  (GRANULAR_TYPES_V2 as readonly string[]).includes(type);

/**
 * A stored granular permission in the v2 shape, or null for types v2 doesn't show (modules, folders).
 * Workflow and data source permissions aren't limited by environment, so they report all four.
 */
export const toGranularPermissionV2 = (permission: GranularPermissions): GranularPermissionV2ResponseDto | null => {
  if (!isGranularTypeV2(permission.type)) return null;
  const appPermission = permission.appsGroupPermissions;
  const dataSourcePermission = permission.dataSourcesGroupPermission;
  let flags: Partial<GranularPermissionFlagsV2ResponseDto>;
  let resources: string[];
  switch (permission.type) {
    case ResourceType.APP:
      if (!appPermission) return null;
      flags = {
        canEdit: !!appPermission.canEdit,
        hideFromDashboard: !!appPermission.hideFromDashboard,
        environments: appEnvironments(appPermission),
      };
      resources = (appPermission.groupApps ?? []).map(({ appId }) => appId);
      break;
    case ResourceType.WORKFLOWS:
      if (!appPermission) return null;
      flags = { canBuild: !!appPermission.canEdit, environments: ALL_ENVIRONMENTS };
      resources = (appPermission.groupApps ?? []).map(({ appId }) => appId);
      break;
    case ResourceType.DATA_SOURCE:
      if (!dataSourcePermission) return null;
      flags = { canConfigure: !!dataSourcePermission.canConfigure, environments: ALL_ENVIRONMENTS };
      resources = (dataSourcePermission.groupDataSources ?? []).map(({ dataSourceId }) => dataSourceId);
      break;
  }
  return Object.assign(new GranularPermissionV2ResponseDto(), {
    id: permission.id,
    type: permission.type,
    applyToAll: !!permission.isAll,
    resources: permission.isAll ? [] : resources,
    permissions: Object.assign(new GranularPermissionFlagsV2ResponseDto(), flags),
  });
};

export const toGroupV2Response = (group: GroupPermissions, granular: GranularPermissions[]): GroupV2ResponseDto =>
  Object.assign(new GroupV2ResponseDto(), {
    id: group.id,
    name: group.name,
    permissions: toGroupFlagsV2(group),
    granularPermissions: granular.map(toGranularPermissionV2).filter(Boolean),
  });

export const toGroupUserV2Response = (user: User, status: string): GroupUserV2ResponseDto =>
  Object.assign(new GroupUserV2ResponseDto(), {
    id: user.id,
    name: [user.firstName, user.lastName].filter(Boolean).join(' '),
    email: user.email,
    status,
  });
