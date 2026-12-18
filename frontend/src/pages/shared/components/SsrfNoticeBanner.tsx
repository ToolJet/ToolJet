import { pickEditionSpecificComponent } from '@/modules/common/helpers/pickEditionSpecificComponent';
import EESsrfNoticeBanner from '@ee/pages/shared/components/SsrfNoticeBanner';

// CE and cloud render nothing; the EE banner opts in by edition.
export default pickEditionSpecificComponent({ ee: EESsrfNoticeBanner });
