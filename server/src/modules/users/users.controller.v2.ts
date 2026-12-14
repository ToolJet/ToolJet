import { ClassSerializerInterceptor, Controller, UseInterceptors } from '@nestjs/common';
import { Request, Response } from 'express';
import { MODULES } from '@modules/app/constants/modules';
import { InitModule } from '@modules/app/decorators/init-module';
import { ListUsersV2QueryDto, ListUserWorkspacesV2QueryDto } from './dto/v2';

@Controller({ path: 'ext', version: '2' })
@InitModule(MODULES.USER)
// No @UseGuards here: inherited guards would run before the Enterprise auth guard.
@UseInterceptors(ClassSerializerInterceptor)
export class UsersControllerV2 {
  listUsers(query: ListUsersV2QueryDto, request: Request, response: Response): Promise<unknown> {
    throw new Error('Method not implemented.');
  }
  getUser(request: Request): unknown {
    throw new Error('Method not implemented.');
  }
  listUserWorkspaces(query: ListUserWorkspacesV2QueryDto, request: Request, response: Response): Promise<unknown> {
    throw new Error('Method not implemented.');
  }
}
