import { ClassSerializerInterceptor, Controller, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { MODULES } from '@modules/app/constants/modules';
import { InitModule } from '@modules/app/decorators/init-module';
import { CreateSluglessAppV2Dto, SluglessAppV2ResponseDto } from '@modules/apps/dto/v2';

@Controller({ path: 'ext', version: '2' })
@InitModule(MODULES.WORKFLOWS)
// No @UseGuards here: inherited guards would run before the Enterprise auth guard.
@UseInterceptors(ClassSerializerInterceptor)
export class WorkflowsControllerV2 {
  createWorkflow(dto: CreateSluglessAppV2Dto, request: Request): Promise<SluglessAppV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
}
