import { ClassSerializerInterceptor, Controller, UseInterceptors } from '@nestjs/common';
import { Request, Response } from 'express';
import { MODULES } from '@modules/app/constants/modules';
import { InitModule } from '@modules/app/decorators/init-module';
import {
  CreateVersionV2Dto,
  ListVersionsV2QueryDto,
  ListVersionsV2ResponseDto,
  PromoteVersionV2Dto,
  UpdateVersionV2Dto,
  VersionV2ResponseDto,
} from './dto/v2';

@Controller({ path: 'ext', version: '2' })
@InitModule(MODULES.VERSION)
// No @UseGuards here: inherited guards would run before the Enterprise auth guard.
@UseInterceptors(ClassSerializerInterceptor)
export class VersionsControllerV2 {
  createVersion(dto: CreateVersionV2Dto, request: Request): Promise<VersionV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  listVersions(
    query: ListVersionsV2QueryDto,
    request: Request,
    response: Response
  ): Promise<ListVersionsV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  getVersion(request: Request): Promise<VersionV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  updateVersion(dto: UpdateVersionV2Dto, request: Request): Promise<VersionV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  deleteVersion(request: Request): Promise<void> {
    throw new Error('Method not implemented.');
  }
  saveVersion(request: Request): Promise<VersionV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  promoteVersion(dto: PromoteVersionV2Dto, request: Request): Promise<VersionV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
}

export class AppVersionsControllerV2 extends VersionsControllerV2 {}
export class ModuleVersionsControllerV2 extends VersionsControllerV2 {}
export class WorkflowVersionsControllerV2 extends VersionsControllerV2 {}
