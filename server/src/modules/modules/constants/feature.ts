import { FEATURE_KEY } from '.';
import { MODULES } from '@modules/app/constants/modules';
import { LICENSE_FIELD } from '@modules/licensing/constants';
import { FeaturesConfig } from '../types';

export const FEATURES: FeaturesConfig = {
  [MODULES.MODULES]: {
    [FEATURE_KEY.CREATE_MODULE]: {
      license: LICENSE_FIELD.MODULES,
      auditLogsKey: 'MODULE_CREATE',
    },
    // Public means viewable without sign-in, not editable: update and delete keep the permission check.
    [FEATURE_KEY.DELETE_MODULE]: {
      license: LICENSE_FIELD.MODULES,
      auditLogsKey: 'MODULE_DELETE',
      shouldNotSkipPublicApp: true,
    },
    [FEATURE_KEY.UPDATE_MODULE]: {
      license: LICENSE_FIELD.MODULES,
      auditLogsKey: 'MODULE_UPDATE',
      shouldNotSkipPublicApp: true,
    },
    [FEATURE_KEY.IMPORT_MODULE]: {
      license: LICENSE_FIELD.MODULES,
    },
    [FEATURE_KEY.EXPORT_MODULE]: {
      license: LICENSE_FIELD.MODULES,
    },
    [FEATURE_KEY.CLONE_MODULE]: {
      license: LICENSE_FIELD.MODULES,
    },
  },
};
