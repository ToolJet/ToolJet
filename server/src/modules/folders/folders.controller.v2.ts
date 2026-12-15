import { ClassSerializerInterceptor, Controller, UseInterceptors } from '@nestjs/common';
import { Request, Response } from 'express';
import { MODULES } from '@modules/app/constants/modules';
import { InitModule } from '@modules/app/decorators/init-module';
import {
  CreateFolderV2Dto,
  FolderV2ResponseDto,
  GetFolderV2QueryDto,
  ListFoldersV2QueryDto,
  ListFoldersV2ResponseDto,
  UpdateFolderV2Dto,
} from './dto/v2';

@Controller({ path: 'ext', version: '2' })
@InitModule(MODULES.FOLDER)
// No @UseGuards here: inherited guards would run before the Enterprise auth guard.
@UseInterceptors(ClassSerializerInterceptor)
export class FoldersControllerV2 {
  createFolder(dto: CreateFolderV2Dto, request: Request): Promise<FolderV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  listFolders(query: ListFoldersV2QueryDto, request: Request, response: Response): Promise<ListFoldersV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  getFolder(query: GetFolderV2QueryDto, request: Request): Promise<FolderV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  updateFolder(dto: UpdateFolderV2Dto, request: Request): Promise<FolderV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  deleteFolder(request: Request): Promise<void> {
    throw new Error('Method not implemented.');
  }
}

export class AppFoldersControllerV2 extends FoldersControllerV2 {}
export class ModuleFoldersControllerV2 extends FoldersControllerV2 {}
export class WorkflowFoldersControllerV2 extends FoldersControllerV2 {}
