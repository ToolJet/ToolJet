import useStore from '@/AppBuilder/_stores/store';
import { shallow } from 'zustand/shallow';
import { isMultiEnvLicensed } from '@/_helpers/multiEnvLicense';

// Saved versions a draft can be created from. Without the licence, versions left in locked environments
// count too; on a licensed workspace a disabled environment's versions stay hidden.
export const useCopyableVersions = () => {
  const { developmentVersions, lockedVersions, featureAccess } = useStore(
    (state) => ({
      developmentVersions: state.developmentVersions,
      lockedVersions: state.lockedVersions,
      featureAccess: state.license?.featureAccess,
    }),
    shallow
  );
  const saved = developmentVersions.filter((version) => version.status !== 'DRAFT');
  return isMultiEnvLicensed(featureAccess) ? saved : [...saved, ...(lockedVersions ?? [])];
};
