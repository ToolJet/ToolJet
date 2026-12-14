import { ClassSerializerInterceptor, Controller, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { MODULES } from '@modules/app/constants/modules';
import { InitModule } from '@modules/app/decorators/init-module';
import { AppV2ResponseDto, SluglessAppV2ResponseDto } from '@modules/apps/dto/v2';
import { ExportResourceV2QueryDto, ExportResourceV2ResponseDto, ImportResourceV2Dto } from './dto/v2';

@Controller({ path: 'ext', version: '2' })
@InitModule(MODULES.IMPORT_EXPORT_RESOURCES)
// No @UseGuards here: inherited guards would run before the Enterprise auth guard.
@UseInterceptors(ClassSerializerInterceptor)
export class ImportExportResourcesControllerV2 {
  importApp(dto: ImportResourceV2Dto, request: Request): Promise<AppV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  exportApp(query: ExportResourceV2QueryDto, request: Request): Promise<ExportResourceV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  importWorkflow(dto: ImportResourceV2Dto, request: Request): Promise<SluglessAppV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  exportWorkflow(query: ExportResourceV2QueryDto, request: Request): Promise<ExportResourceV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
}
