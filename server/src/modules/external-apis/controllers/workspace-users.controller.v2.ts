import { MODULES } from '@modules/app/constants/modules';
import { InitModule } from '@modules/app/decorators/init-module';
import { Controller, UseGuards, UseInterceptors, ClassSerializerInterceptor } from '@nestjs/common';
import { FeatureAbilityGuard } from '../ability/guard';
import { IExternalApisWorkspaceUsersControllerV2 } from '../Interfaces/IController';
import {
  AddWorkspaceUserV2Dto,
  UpdateWorkspaceUserV2Dto,
  ListWorkspaceUsersV2QueryDto,
  WorkspaceUserV2ResponseDto,
} from '../dto';

@Controller({ path: 'ext', version: '2' })
@InitModule(MODULES.EXTERNAL_APIS)
@UseGuards(FeatureAbilityGuard)
@UseInterceptors(ClassSerializerInterceptor)
export class ExternalApisWorkspaceUsersControllerV2 implements IExternalApisWorkspaceUsersControllerV2 {
  addWorkspaceUser(workspaceIdentifier: string, dto: AddWorkspaceUserV2Dto): Promise<WorkspaceUserV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  listWorkspaceUsers(workspaceIdentifier: string, query: ListWorkspaceUsersV2QueryDto): Promise<any> {
    throw new Error('Method not implemented.');
  }
  getWorkspaceUser(workspaceIdentifier: string, userIdentifier: string): Promise<any> {
    throw new Error('Method not implemented.');
  }
  updateWorkspaceUser(
    workspaceIdentifier: string,
    userIdentifier: string,
    dto: UpdateWorkspaceUserV2Dto
  ): Promise<any> {
    throw new Error('Method not implemented.');
  }
}
