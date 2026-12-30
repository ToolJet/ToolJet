import { pickEditionSpecificComponent } from '@/modules/common/helpers/pickEditionSpecificComponent';
import EEBuildWithAIButton from '@ee/pages/AppsDashboard/components/BuildWithAIButton';

import type { BuildWithAIButtonProps } from '@ee/pages/AppsDashboard/components/BuildWithAIButton';

// Community edition has no AI builder, so it renders nothing.
export default pickEditionSpecificComponent<BuildWithAIButtonProps>({
  ee: EEBuildWithAIButton,
  cloudSameAsEE: true,
});
