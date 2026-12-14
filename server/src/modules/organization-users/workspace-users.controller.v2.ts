import { ClassSerializerInterceptor, Controller, UseInterceptors } from '@nestjs/common';
import { Request, Response } from 'express';
import { MODULES } from '@modules/app/constants/modules';
import { InitModule } from '@modules/app/decorators/init-module';
import {
  BulkCreateWorkspaceUsersV2ResponseDto,
  BulkUpdateWorkspaceUsersV2Dto,
  BulkUpdateWorkspaceUsersV2ResponseDto,
  CreateWorkspaceUserV2Dto,
  ListWorkspaceUserGroupsV2QueryDto,
  ListWorkspaceUserGroupsV2ResponseDto,
  ListWorkspaceUsersV2QueryDto,
  ListWorkspaceUsersV2ResponseDto,
  UpdateWorkspaceUserV2Dto,
  WorkspaceUserV2ResponseDto,
} from './dto/v2';

@Controller({ path: 'ext', version: '2' })
@InitModule(MODULES.ORGANIZATION_USER)
// No @UseGuards here: inherited guards would run before the Enterprise auth guard.
@UseInterceptors(ClassSerializerInterceptor)
export class OrganizationUsersWorkspaceUsersControllerV2 {
  createWorkspaceUser(dto: CreateWorkspaceUserV2Dto, request: Request): Promise<WorkspaceUserV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  bulkCreateWorkspaceUsers(
    body: { users?: unknown },
    request: Request,
    file?: { buffer: Buffer }
  ): Promise<BulkCreateWorkspaceUsersV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  listWorkspaceUsers(
    query: ListWorkspaceUsersV2QueryDto,
    request: Request,
    response: Response
  ): Promise<ListWorkspaceUsersV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  getWorkspaceUser(request: Request): Promise<WorkspaceUserV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  listWorkspaceUserGroups(
    query: ListWorkspaceUserGroupsV2QueryDto,
    request: Request,
    response: Response
  ): Promise<ListWorkspaceUserGroupsV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  updateWorkspaceUser(dto: UpdateWorkspaceUserV2Dto, request: Request): Promise<WorkspaceUserV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  bulkUpdateWorkspaceUsers(
    dto: BulkUpdateWorkspaceUsersV2Dto,
    request: Request
  ): Promise<BulkUpdateWorkspaceUsersV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  archiveWorkspaceUser(request: Request): Promise<void> {
    throw new Error('Method not implemented.');
  }
  unarchiveWorkspaceUser(request: Request): Promise<void> {
    throw new Error('Method not implemented.');
  }
}
