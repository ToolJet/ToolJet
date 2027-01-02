import type { ComponentType } from 'react';

import { pickEditionSpecificComponent } from '@/modules/common/helpers/pickEditionSpecificComponent';
import { PushAppsModal as EEPushAppsModal } from '@ee/modules/Appbuilder/components/GitSyncManager/PushAppsModal';
import { PushValidationErrorModal as EEPushValidationErrorModal } from '@ee/modules/Appbuilder/components/GitSyncManager/PushValidationErrorModal';

export interface PushAppsModalProps {
  show: boolean;
  onClose: () => void;
  resourceType: string;
  resourceName?: string;
  fromEditor?: boolean;
  onSuccess: () => void;
  appName?: string;
  appGitId?: string;
  versionId?: string | null;
  appsList?: unknown[];
}

export interface PushValidationErrorModalProps {
  show: boolean;
  onClose: () => void;
  errorType: string;
  resourceType: string;
  affectedResources: string[];
}

// Git sync is enterprise only; both modals render nothing on community. The EE files are untyped JS,
// so they are cast to the props the callers actually pass.
export const PushAppsModal = pickEditionSpecificComponent<PushAppsModalProps>({
  ee: EEPushAppsModal as ComponentType<PushAppsModalProps>,
  cloudSameAsEE: true,
});

export const PushValidationErrorModal = pickEditionSpecificComponent<PushValidationErrorModalProps>({
  ee: EEPushValidationErrorModal as ComponentType<PushValidationErrorModalProps>,
  cloudSameAsEE: true,
});
