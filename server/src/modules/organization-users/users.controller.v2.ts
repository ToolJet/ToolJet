import { ClassSerializerInterceptor, Controller, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { MODULES } from '@modules/app/constants/modules';
import { InitModule } from '@modules/app/decorators/init-module';
import { UpdateUserV2Dto } from '@modules/users/dto/v2';

@Controller({ path: 'ext', version: '2' })
@InitModule(MODULES.ORGANIZATION_USER)
// No @UseGuards here: inherited guards would run before the Enterprise auth guard.
@UseInterceptors(ClassSerializerInterceptor)
export class OrganizationUsersUsersControllerV2 {
  updateUser(dto: UpdateUserV2Dto, request: Request): Promise<unknown> {
    throw new Error('Method not implemented.');
  }
  archiveUser(request: Request): Promise<void> {
    throw new Error('Method not implemented.');
  }
  unarchiveUser(request: Request): Promise<void> {
    throw new Error('Method not implemented.');
  }
}
