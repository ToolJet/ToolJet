import { Injectable } from '@nestjs/common';
import { FeatureAbilityFactory } from '.';
import { AbilityGuard } from '@modules/app/guards/ability.guard';
import { DataSource } from '@entities/data_source.entity';
import { MODULES } from '@modules/app/constants/modules';
import { ResourceDetails } from '@modules/app/types';

abstract class DataSourceAbilityGuard extends AbilityGuard {
  protected getAbilityFactory() {
    return FeatureAbilityFactory;
  }

  protected getSubjectType() {
    return DataSource;
  }
  protected forwardAbility(): boolean {
    return true; // Forward the ability to the next guard
  }
}

@Injectable()
export class FeatureAbilityGuard extends DataSourceAbilityGuard {
  protected getResource(): ResourceDetails {
    return {
      resourceType: MODULES.GLOBAL_DATA_SOURCE,
    };
  }
}

@Injectable()
export class DashboardReadAbilityGuard extends DataSourceAbilityGuard {
  protected getResource(): ResourceDetails[] {
    // The list and kinds responses also need folder visibility and actions.
    return [{ resourceType: MODULES.GLOBAL_DATA_SOURCE }, { resourceType: MODULES.DATA_SOURCE_FOLDER }];
  }
}
