import { CreateGranularPermissionDto, UpdateGranularPermissionDto } from '../dto/granular-permissions';
import { GranularPermissions } from '@entities/granular_permissions.entity';
import { User as UserEntity } from '@entities/user.entity';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';
import { Injectable, Controller, UseGuards, Get, Post, Param, Body, Put, Delete } from '@nestjs/common';
import { GranularPermissionsService } from '../services/granular-permissions.service';
import { User } from '@modules/app/decorators/user.decorator';
import { GroupExistenceGuard } from '../guards/group-existance.guard';
import { InitModule } from '@modules/app/decorators/init-module';
import { MODULES } from '@modules/app/constants/modules';
import { InitFeature } from '@modules/app/decorators/init-feature.decorator';
import { FEATURE_KEY, ResourceType } from '../constants';
import { FeatureAbilityGuard } from '../ability/guard';
import { IGranularPermissionsController } from '../interfaces/IController';
import { AddableResourceItem } from '../types/granular_permissions';

@Injectable()
@Controller({
  path: 'group-permissions',
  version: '2',
})
@InitModule(MODULES.GROUP_PERMISSIONS)
@UseGuards(JwtAuthGuard)
export class GranularPermissionsController implements IGranularPermissionsController {
  constructor(protected granularPermissionsService: GranularPermissionsService) {}

  @InitFeature(FEATURE_KEY.GET_ADDABLE_APPS)
  @UseGuards(GroupExistenceGuard, FeatureAbilityGuard)
  @Get('granular-permissions/addable-apps')
  async getAddableApps(@User() user: UserEntity): Promise<AddableResourceItem[]> {
    return await this.granularPermissionsService.getAddableApps(user.organizationId);
  }

  @InitFeature(FEATURE_KEY.GET_ADDABLE_DS)
  @UseGuards(GroupExistenceGuard, FeatureAbilityGuard)
  @Get('granular-permissions/addable-data-sources')
  async getAddableDs(@User() user: UserEntity): Promise<AddableResourceItem[]> {
    return await this.granularPermissionsService.getAddableDataSources(user.organizationId);
  }

  @InitFeature(FEATURE_KEY.GET_ADDABLE_TOOLJET_DB_TABLES)
  @UseGuards(GroupExistenceGuard, FeatureAbilityGuard)
  @Get('granular-permissions/addable-tooljet-db-tables')
  async getAddableTooljetDbTables(@User() user: UserEntity): Promise<AddableResourceItem[]> {
    return await this.granularPermissionsService.getAddableTooljetDbTables(user.organizationId);
  }

  @InitFeature(FEATURE_KEY.GET_ADDABLE_FOLDERS)
  @UseGuards(GroupExistenceGuard, FeatureAbilityGuard)
  @Get('granular-permissions/addable-folders')
  async getAddableFolders(@User() user: UserEntity): Promise<AddableResourceItem[]> {
    return await this.granularPermissionsService.getAddableFolders(user.organizationId);
  }

  @InitFeature(FEATURE_KEY.GET_ADDABLE_WORKFLOW_FOLDERS)
  @UseGuards(GroupExistenceGuard, FeatureAbilityGuard)
  @Get('granular-permissions/addable-workflow-folders')
  async getAddableWorkflowFolders(@User() user: UserEntity): Promise<AddableResourceItem[]> {
    return await this.granularPermissionsService.getAddableWorkflowFolders(user.organizationId);
  }

  @InitFeature(FEATURE_KEY.GET_ADDABLE_MODULE_FOLDERS)
  @UseGuards(GroupExistenceGuard, FeatureAbilityGuard)
  @Get('granular-permissions/addable-module-folders')
  async getAddableModuleFolders(@User() user: UserEntity): Promise<AddableResourceItem[]> {
    return await this.granularPermissionsService.getAddableModuleFolders(user.organizationId);
  }

  @InitFeature(FEATURE_KEY.GET_ADDABLE_DATA_SOURCE_FOLDERS)
  @UseGuards(GroupExistenceGuard, FeatureAbilityGuard)
  @Get('granular-permissions/addable-data-source-folders')
  async getAddableDataSourceFolders(@User() user: UserEntity): Promise<AddableResourceItem[]> {
    return await this.granularPermissionsService.getAddableDataSourceFolders(user.organizationId);
  }

  @InitFeature(FEATURE_KEY.CREATE_GRANULAR_APP_PERMISSIONS)
  @UseGuards(GroupExistenceGuard, FeatureAbilityGuard)
  @Post(':id/granular-permissions/app')
  async createGranularAppPermissions(
    @User() user: UserEntity,
    @Param('id') groupId: string,
    @Body() createGranularPermissionsDto: CreateGranularPermissionDto
  ) {
    createGranularPermissionsDto.groupId = groupId;
    return await this.granularPermissionsService.create(user, createGranularPermissionsDto);
  }

  @InitFeature(FEATURE_KEY.CREATE_GRANULAR_DATA_PERMISSIONS)
  @UseGuards(GroupExistenceGuard, FeatureAbilityGuard)
  @Post(':id/granular-permissions/data-source')
  async createGranularDataPermissions(
    @User() user: UserEntity,
    @Param('id') groupId: string,
    @Body() createGranularPermissionsDto: CreateGranularPermissionDto
  ) {
    createGranularPermissionsDto.groupId = groupId;
    return await this.granularPermissionsService.create(user, createGranularPermissionsDto);
  }

  @InitFeature(FEATURE_KEY.CREATE_GRANULAR_TOOLJET_DB_PERMISSIONS)
  @UseGuards(GroupExistenceGuard, FeatureAbilityGuard)
  @Post(':id/granular-permissions/tooljet-db')
  async createGranularTooljetDbPermissions(
    @User() user: UserEntity,
    @Param('id') groupId: string,
    @Body() createGranularPermissionsDto: CreateGranularPermissionDto
  ) {
    createGranularPermissionsDto.groupId = groupId;
    return await this.granularPermissionsService.create(user, createGranularPermissionsDto);
  }

  @InitFeature(FEATURE_KEY.CREATE_GRANULAR_FOLDER_PERMISSIONS)
  @UseGuards(GroupExistenceGuard, FeatureAbilityGuard)
  @Post(':id/granular-permissions/folder')
  async createGranularFolderPermissions(
    @User() user: UserEntity,
    @Param('id') groupId: string,
    @Body() createGranularPermissionsDto: CreateGranularPermissionDto
  ) {
    createGranularPermissionsDto.groupId = groupId;
    return await this.granularPermissionsService.create(user, createGranularPermissionsDto);
  }

  @InitFeature(FEATURE_KEY.CREATE_GRANULAR_WORKFLOW_FOLDER_PERMISSIONS)
  @UseGuards(GroupExistenceGuard, FeatureAbilityGuard)
  @Post(':id/granular-permissions/workflow-folder')
  async createGranularWorkflowFolderPermissions(
    @User() user: UserEntity,
    @Param('id') groupId: string,
    @Body() createGranularPermissionsDto: CreateGranularPermissionDto
  ) {
    createGranularPermissionsDto.groupId = groupId;
    return await this.granularPermissionsService.create(user, createGranularPermissionsDto);
  }

  @InitFeature(FEATURE_KEY.CREATE_GRANULAR_MODULE_FOLDER_PERMISSIONS)
  @UseGuards(GroupExistenceGuard, FeatureAbilityGuard)
  @Post(':id/granular-permissions/module-folder')
  async createGranularModuleFolderPermissions(
    @User() user: UserEntity,
    @Param('id') groupId: string,
    @Body() createGranularPermissionsDto: CreateGranularPermissionDto
  ) {
    createGranularPermissionsDto.groupId = groupId;
    return await this.granularPermissionsService.create(user, createGranularPermissionsDto);
  }

  @InitFeature(FEATURE_KEY.CREATE_GRANULAR_DATA_SOURCE_FOLDER_PERMISSIONS)
  @UseGuards(GroupExistenceGuard, FeatureAbilityGuard)
  @Post(':id/granular-permissions/data-source-folder')
  async createGranularDataSourceFolderPermissions(
    @User() user: UserEntity,
    @Param('id') groupId: string,
    @Body() createGranularPermissionsDto: CreateGranularPermissionDto
  ) {
    createGranularPermissionsDto.groupId = groupId;
    return await this.granularPermissionsService.create(user, createGranularPermissionsDto);
  }

  @InitFeature(FEATURE_KEY.GET_ALL_GRANULAR_PERMISSIONS)
  @UseGuards(GroupExistenceGuard, FeatureAbilityGuard)
  @Get(':id/granular-permissions')
  async getAllGranularPermissions(
    @User() user: UserEntity,
    @Param('id') groupId: string
  ): Promise<GranularPermissions[]> {
    return await this.granularPermissionsService.getAll(groupId, user.organizationId, { filterDataSource: true });
  }

  @InitFeature(FEATURE_KEY.UPDATE_GRANULAR_APP_PERMISSIONS)
  @UseGuards(FeatureAbilityGuard)
  @Put('granular-permissions/app/:id')
  async updateGranularAppPermissions(
    @User() user: UserEntity,
    @Param('id') granularPermissionsId: string,
    @Body() updateGranularPermissionDto: UpdateGranularPermissionDto<any>
  ) {
    await this.granularPermissionsService.update(granularPermissionsId, user, updateGranularPermissionDto);
  }

  @InitFeature(FEATURE_KEY.UPDATE_GRANULAR_DATA_PERMISSIONS)
  @UseGuards(FeatureAbilityGuard)
  @Put('granular-permissions/data-source/:id')
  async updateGranularDataPermissions(
    @User() user: UserEntity,
    @Param('id') granularPermissionsId: string,
    @Body() updateGranularPermissionDto: UpdateGranularPermissionDto<any>
  ) {
    await this.granularPermissionsService.update(granularPermissionsId, user, updateGranularPermissionDto);
  }

  @InitFeature(FEATURE_KEY.UPDATE_GRANULAR_TOOLJET_DB_PERMISSIONS)
  @UseGuards(FeatureAbilityGuard)
  @Put('granular-permissions/tooljet-db/:id')
  async updateGranularTooljetDbPermissions(
    @User() user: UserEntity,
    @Param('id') granularPermissionsId: string,
    @Body() updateGranularPermissionDto: UpdateGranularPermissionDto<ResourceType.TOOLJET_DB_TABLE>
  ) {
    await this.granularPermissionsService.update(granularPermissionsId, user, updateGranularPermissionDto);
  }

  @InitFeature(FEATURE_KEY.DELETE_GRANULAR_TOOLJET_DB_PERMISSIONS)
  @UseGuards(FeatureAbilityGuard)
  @Delete('granular-permissions/tooljet-db/:id')
  async deleteGranularTooljetDbPermissions(
    @User() user: UserEntity,
    @Param('id') granularPermissionsId: string
  ): Promise<void> {
    await this.granularPermissionsService.delete(granularPermissionsId, user);
  }

  @InitFeature(FEATURE_KEY.UPDATE_GRANULAR_FOLDER_PERMISSIONS)
  @UseGuards(FeatureAbilityGuard)
  @Put('granular-permissions/folder/:id')
  async updateGranularFolderPermissions(
    @User() user: UserEntity,
    @Param('id') granularPermissionsId: string,
    @Body() updateGranularPermissionDto: UpdateGranularPermissionDto<any>
  ) {
    await this.granularPermissionsService.update(granularPermissionsId, user, updateGranularPermissionDto);
  }

  @InitFeature(FEATURE_KEY.UPDATE_GRANULAR_WORKFLOW_FOLDER_PERMISSIONS)
  @UseGuards(FeatureAbilityGuard)
  @Put('granular-permissions/workflow-folder/:id')
  async updateGranularWorkflowFolderPermissions(
    @User() user: UserEntity,
    @Param('id') granularPermissionsId: string,
    @Body() updateGranularPermissionDto: UpdateGranularPermissionDto<any>
  ) {
    await this.granularPermissionsService.update(granularPermissionsId, user, updateGranularPermissionDto);
  }

  @InitFeature(FEATURE_KEY.UPDATE_GRANULAR_MODULE_FOLDER_PERMISSIONS)
  @UseGuards(FeatureAbilityGuard)
  @Put('granular-permissions/module-folder/:id')
  async updateGranularModuleFolderPermissions(
    @User() user: UserEntity,
    @Param('id') granularPermissionsId: string,
    @Body() updateGranularPermissionDto: UpdateGranularPermissionDto<any>
  ) {
    await this.granularPermissionsService.update(granularPermissionsId, user, updateGranularPermissionDto);
  }

  @InitFeature(FEATURE_KEY.UPDATE_GRANULAR_DATA_SOURCE_FOLDER_PERMISSIONS)
  @UseGuards(FeatureAbilityGuard)
  @Put('granular-permissions/data-source-folder/:id')
  async updateGranularDataSourceFolderPermissions(
    @User() user: UserEntity,
    @Param('id') granularPermissionsId: string,
    @Body() updateGranularPermissionDto: UpdateGranularPermissionDto<any>
  ) {
    await this.granularPermissionsService.update(granularPermissionsId, user, updateGranularPermissionDto);
  }

  @InitFeature(FEATURE_KEY.DELETE_GRANULAR_APP_PERMISSIONS)
  @UseGuards(FeatureAbilityGuard)
  @Delete('granular-permissions/app/:id')
  async deleteGranularAppPermissions(
    @User() user: UserEntity,
    @Param('id') granularPermissionsId: string
  ): Promise<void> {
    await this.granularPermissionsService.delete(granularPermissionsId, user);
  }

  @InitFeature(FEATURE_KEY.DELETE_GRANULAR_DATA_PERMISSIONS)
  @UseGuards(FeatureAbilityGuard)
  @Delete('granular-permissions/data-source/:id')
  async deleteGranularDataPermissions(
    @User() user: UserEntity,
    @Param('id') granularPermissionsId: string
  ): Promise<void> {
    await this.granularPermissionsService.delete(granularPermissionsId, user);
  }

  @InitFeature(FEATURE_KEY.DELETE_GRANULAR_FOLDER_PERMISSIONS)
  @UseGuards(FeatureAbilityGuard)
  @Delete('granular-permissions/folder/:id')
  async deleteGranularFolderPermissions(
    @User() user: UserEntity,
    @Param('id') granularPermissionsId: string
  ): Promise<void> {
    await this.granularPermissionsService.delete(granularPermissionsId, user);
  }

  @InitFeature(FEATURE_KEY.DELETE_GRANULAR_WORKFLOW_FOLDER_PERMISSIONS)
  @UseGuards(FeatureAbilityGuard)
  @Delete('granular-permissions/workflow-folder/:id')
  async deleteGranularWorkflowFolderPermissions(
    @User() user: UserEntity,
    @Param('id') granularPermissionsId: string
  ): Promise<void> {
    await this.granularPermissionsService.delete(granularPermissionsId, user);
  }

  @InitFeature(FEATURE_KEY.DELETE_GRANULAR_MODULE_FOLDER_PERMISSIONS)
  @UseGuards(FeatureAbilityGuard)
  @Delete('granular-permissions/module-folder/:id')
  async deleteGranularModuleFolderPermissions(
    @User() user: UserEntity,
    @Param('id') granularPermissionsId: string
  ): Promise<void> {
    await this.granularPermissionsService.delete(granularPermissionsId, user);
  }

  @InitFeature(FEATURE_KEY.DELETE_GRANULAR_DATA_SOURCE_FOLDER_PERMISSIONS)
  @UseGuards(FeatureAbilityGuard)
  @Delete('granular-permissions/data-source-folder/:id')
  async deleteGranularDataSourceFolderPermissions(
    @User() user: UserEntity,
    @Param('id') granularPermissionsId: string
  ): Promise<void> {
    await this.granularPermissionsService.delete(granularPermissionsId, user);
  }
}
