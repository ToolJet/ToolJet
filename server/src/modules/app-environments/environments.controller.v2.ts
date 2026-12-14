import { ClassSerializerInterceptor, Controller, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { MODULES } from '@modules/app/constants/modules';
import { InitModule } from '@modules/app/decorators/init-module';
import { ListEnvironmentsV2ResponseDto } from './dto/v2';

@Controller({ path: 'ext', version: '2' })
@InitModule(MODULES.APP_ENVIRONMENTS)
// No @UseGuards here: inherited guards would run before the Enterprise auth guard.
@UseInterceptors(ClassSerializerInterceptor)
export class EnvironmentsControllerV2 {
  listEnvironments(request: Request): Promise<ListEnvironmentsV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
}
