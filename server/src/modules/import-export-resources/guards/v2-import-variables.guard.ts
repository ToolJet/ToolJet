import { BadRequestException, CanActivate, ExecutionContext, Type, mixin } from '@nestjs/common';
import { APP_TYPES } from '@modules/apps/constants';
import { INVALID_DEFINITION_CODE } from '../constants';
import { ImportVariablesGuard } from './import-variables.guard';

// The dashboard's import variable preflight; v2 answers its 400 with the route's invalid-definition code.
export function asV2ImportVariablesGuard(type: APP_TYPES): Type<CanActivate> {
  class V2ImportVariablesGuard extends ImportVariablesGuard {
    canActivate(context: ExecutionContext): boolean {
      try {
        return super.canActivate(context);
      } catch (error) {
        if (error instanceof BadRequestException) {
          throw new BadRequestException({ code: INVALID_DEFINITION_CODE[type], message: error.message });
        }
        throw error;
      }
    }
  }
  return mixin(V2ImportVariablesGuard);
}
