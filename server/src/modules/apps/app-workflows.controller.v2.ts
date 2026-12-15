import { ClassSerializerInterceptor, Controller, UseInterceptors } from '@nestjs/common';
import { Request, Response } from 'express';
import { MODULES } from '@modules/app/constants/modules';
import { InitModule } from '@modules/app/decorators/init-module';
import {
  ListAppsV2QueryDto,
  ListSluglessAppsV2ResponseDto,
  SluglessAppV2ResponseDto,
  UpdateSluglessAppV2Dto,
} from './dto/v2';

@Controller({ path: 'ext', version: '2' })
@InitModule(MODULES.APP)
// No @UseGuards here: inherited guards would run before the Enterprise auth guard.
@UseInterceptors(ClassSerializerInterceptor)
export class AppWorkflowsControllerV2 {
  listWorkflows(
    query: ListAppsV2QueryDto,
    request: Request,
    response: Response
  ): Promise<ListSluglessAppsV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  getWorkflow(request: Request): Promise<SluglessAppV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  updateWorkflow(dto: UpdateSluglessAppV2Dto, request: Request): Promise<SluglessAppV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  deleteWorkflow(request: Request): Promise<void> {
    throw new Error('Method not implemented.');
  }
}
