import { CanActivate, ExecutionContext, HttpException, Type, mixin } from '@nestjs/common';

const WORKFLOWS_NOT_LICENSED = 'Workflow is not enabled in the license, contact admin';

// The dashboard answers 404 when workflows are not licensed; v2 answers 451 like its other licence limits.
export function asV2WorkflowLicence(Guard: Type<CanActivate>): Type<CanActivate> {
  class V2WorkflowLicenceGuard extends Guard {
    async canActivate(context: ExecutionContext): Promise<boolean> {
      try {
        return (await super.canActivate(context)) as boolean;
      } catch (error) {
        if (error instanceof HttpException && error.getStatus() === 404 && error.message === WORKFLOWS_NOT_LICENSED) {
          throw new HttpException(WORKFLOWS_NOT_LICENSED, 451);
        }
        throw error;
      }
    }
  }
  return mixin(V2WorkflowLicenceGuard);
}
