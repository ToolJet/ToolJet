import React from 'react';

import { pickEditionSpecificComponent } from '@/modules/common/helpers/pickEditionSpecificComponent';

import EEPlanTag, { type PlanTagProps } from '@ee/pages/shared/components/PlanTag';

// Community has no plan gating, so it shows the wrapped content as is.
const CEPlanTag = ({ children }: PlanTagProps) => <>{children}</>;

export default pickEditionSpecificComponent<PlanTagProps>({
  ce: CEPlanTag,
  ee: EEPlanTag,
  cloudSameAsEE: true,
});
