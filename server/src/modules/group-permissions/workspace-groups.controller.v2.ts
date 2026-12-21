import { ClassSerializerInterceptor, Controller, UseInterceptors } from '@nestjs/common';
import { Request, Response } from 'express';
import { MODULES } from '@modules/app/constants/modules';
import { InitModule } from '@modules/app/decorators/init-module';
import {
  AddGroupUserV2Dto,
  BulkAddGroupUsersV2Dto,
  BulkAddGroupUsersV2ResponseDto,
  CreateGroupV2Dto,
  GroupUserV2ResponseDto,
  GroupV2ResponseDto,
  ListGroupUsersV2QueryDto,
  ListGroupUsersV2ResponseDto,
  ListGroupsV2QueryDto,
  ListGroupsV2ResponseDto,
  UpdateGroupV2Dto,
} from './dto/v2';

@Controller({ path: 'ext', version: '2' })
@InitModule(MODULES.GROUP_PERMISSIONS)
// No @UseGuards here: inherited guards would run before the Enterprise auth guard.
@UseInterceptors(ClassSerializerInterceptor)
export class WorkspaceGroupsControllerV2 {
  createGroup(dto: CreateGroupV2Dto, request: Request): Promise<GroupV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  listGroups(query: ListGroupsV2QueryDto, request: Request, response: Response): Promise<ListGroupsV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  getGroup(request: Request): Promise<GroupV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  updateGroup(dto: UpdateGroupV2Dto, request: Request): Promise<GroupV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  deleteGroup(request: Request): Promise<void> {
    throw new Error('Method not implemented.');
  }
  addGroupUser(dto: AddGroupUserV2Dto, request: Request): Promise<GroupUserV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  bulkAddGroupUsers(dto: BulkAddGroupUsersV2Dto, request: Request): Promise<BulkAddGroupUsersV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  listGroupUsers(
    query: ListGroupUsersV2QueryDto,
    request: Request,
    response: Response
  ): Promise<ListGroupUsersV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  removeGroupUser(request: Request): Promise<void> {
    throw new Error('Method not implemented.');
  }
}
