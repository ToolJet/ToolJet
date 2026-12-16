import { Injectable } from '@nestjs/common';
import { FeatureAbilityFactory } from '.';
import { AbilityGuard } from '@modules/app/guards/ability.guard';
import { AppCommentThread } from '@entities/app_comment_thread.entity';
import { ResourceDetails } from '@modules/app/types';
import { MODULES } from '@modules/app/constants/modules';

/** Runs after ValidAppGuard or ValidateCommentThreadGuard, which set the app as `tj_resource_id`. */
@Injectable()
export class FeatureAbilityGuard extends AbilityGuard {
  protected getResource(): ResourceDetails[] {
    return [{ resourceType: MODULES.APP_COMMENTS }, { resourceType: MODULES.APP }];
  }

  protected getAbilityFactory() {
    return FeatureAbilityFactory;
  }

  protected getSubjectType() {
    return AppCommentThread;
  }

  protected forwardAbility(): boolean {
    return true;
  }
}
