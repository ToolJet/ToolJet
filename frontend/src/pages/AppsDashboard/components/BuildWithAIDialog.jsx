import { pickEditionSpecificComponent } from '@/modules/common/helpers/pickEditionSpecificComponent';
import EEBuildWithAIDialog from '@ee/pages/AppsDashboard/components/BuildWithAIDialog';

// Community edition has no AI builder, so it renders nothing.
export default pickEditionSpecificComponent({
  ee: EEBuildWithAIDialog,
  cloudSameAsEE: true,
});
