import { ClassSerializerInterceptor, Controller, UseInterceptors } from '@nestjs/common';
import { Request, Response } from 'express';
import { MODULES } from '@modules/app/constants/modules';
import { InitModule } from '@modules/app/decorators/init-module';
import { ListAppsV2QueryDto } from '@modules/apps/dto/v2';
import {
  ExportResourceV2QueryDto,
  ExportResourceV2ResponseDto,
  ImportResourceV2Dto,
} from '@modules/import-export-resources/dto/v2';
import { CreateModuleV2Dto, ListModulesV2ResponseDto, ModuleV2ResponseDto, UpdateModuleV2Dto } from './dto/v2';

@Controller({ path: 'ext', version: '2' })
@InitModule(MODULES.MODULES)
// No @UseGuards here: inherited guards would run before the Enterprise auth guard.
@UseInterceptors(ClassSerializerInterceptor)
export class ModulesControllerV2 {
  createModule(dto: CreateModuleV2Dto, request: Request): Promise<ModuleV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  importModule(dto: ImportResourceV2Dto, request: Request): Promise<ModuleV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  exportModule(query: ExportResourceV2QueryDto, request: Request): Promise<ExportResourceV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  listModules(query: ListAppsV2QueryDto, request: Request, response: Response): Promise<ListModulesV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  getModule(request: Request): Promise<ModuleV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  updateModule(dto: UpdateModuleV2Dto, request: Request): Promise<ModuleV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  deleteModule(request: Request): Promise<void> {
    throw new Error('Method not implemented.');
  }
}
