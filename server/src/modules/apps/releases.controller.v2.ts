import { Controller } from '@nestjs/common';
import { Request } from 'express';
import { MODULES } from '@modules/app/constants/modules';
import { InitModule } from '@modules/app/decorators/init-module';
import { VersionV2ResponseDto } from '@modules/versions/dto/v2';

@Controller({ path: 'ext', version: '2' })
@InitModule(MODULES.APP)
// No @UseGuards here: inherited guards would run before the Enterprise auth guard.
export class ReleasesControllerV2 {
  releaseVersion(request: Request): Promise<VersionV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
}

export class AppReleasesControllerV2 extends ReleasesControllerV2 {}
export class ModuleReleasesControllerV2 extends ReleasesControllerV2 {}
export class WorkflowReleasesControllerV2 extends ReleasesControllerV2 {}
