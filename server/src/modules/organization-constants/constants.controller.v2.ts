import { ClassSerializerInterceptor, Controller, UseInterceptors } from '@nestjs/common';
import { Request, Response } from 'express';
import { MODULES } from '@modules/app/constants/modules';
import { InitModule } from '@modules/app/decorators/init-module';
import {
  ConstantV2ResponseDto,
  CreateConstantV2Dto,
  ListConstantsV2QueryDto,
  ListConstantsV2ResponseDto,
  UpdateConstantV2Dto,
} from './dto/v2';

@Controller({ path: 'ext', version: '2' })
@InitModule(MODULES.ORGANIZATION_CONSTANT)
// No @UseGuards here: inherited guards would run before the Enterprise auth guard.
@UseInterceptors(ClassSerializerInterceptor)
export class WorkspaceConstantsControllerV2 {
  createConstant(dto: CreateConstantV2Dto, request: Request): Promise<ConstantV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  listConstants(
    query: ListConstantsV2QueryDto,
    request: Request,
    response: Response
  ): Promise<ListConstantsV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  getConstant(request: Request): Promise<ConstantV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  updateConstant(dto: UpdateConstantV2Dto, request: Request): Promise<ConstantV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  deleteConstant(request: Request): Promise<void> {
    throw new Error('Method not implemented.');
  }
}
