import { ClassSerializerInterceptor, Controller, UseInterceptors } from '@nestjs/common';
import { Request, Response } from 'express';
import { MODULES } from '@modules/app/constants/modules';
import { InitModule } from '@modules/app/decorators/init-module';
import { AppV2ResponseDto, CreateAppV2Dto, ListAppsV2QueryDto, ListAppsV2ResponseDto, UpdateAppV2Dto } from './dto/v2';

@Controller({ path: 'ext', version: '2' })
@InitModule(MODULES.APP)
// No @UseGuards here: inherited guards would run before the Enterprise auth guard.
@UseInterceptors(ClassSerializerInterceptor)
export class AppsControllerV2 {
  createApp(dto: CreateAppV2Dto, request: Request): Promise<AppV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  listApps(query: ListAppsV2QueryDto, request: Request, response: Response): Promise<ListAppsV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  getApp(request: Request): Promise<AppV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  updateApp(dto: UpdateAppV2Dto, request: Request): Promise<AppV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  deleteApp(request: Request): Promise<void> {
    throw new Error('Method not implemented.');
  }
}
