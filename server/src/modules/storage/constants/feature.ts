import { FEATURE_KEY } from './index';
import { MODULES } from '@modules/app/constants/modules';
import { LICENSE_FIELD } from '@modules/licensing/constants';
import { FeatureConfig } from '@modules/app/types';
import { FeaturesConfig } from '../types';

// ponytail: no audit log entries for Storage yet (backlog); add auditLogsKey here when it comes back.
const licensed = (): FeatureConfig => ({ license: LICENSE_FIELD.STORAGE });

/** Reads stay open when the license lapses, so a workspace can still see and take out its files; writes are blocked. */
const readable = (): FeatureConfig => ({});

export const FEATURES: FeaturesConfig = {
  [MODULES.STORAGE]: {
    [FEATURE_KEY.GET_SETTINGS]: readable(),
    [FEATURE_KEY.UPDATE_SETTINGS]: licensed(),
    [FEATURE_KEY.LIST_BUCKETS]: readable(),
    [FEATURE_KEY.CREATE_BUCKET]: licensed(),
    [FEATURE_KEY.UPDATE_BUCKET]: licensed(),
    [FEATURE_KEY.DELETE_BUCKET]: licensed(),
    [FEATURE_KEY.LIST_OBJECTS]: readable(),
    [FEATURE_KEY.UPLOAD_OBJECT]: licensed(),
    [FEATURE_KEY.DOWNLOAD_OBJECT]: readable(),
    [FEATURE_KEY.UPDATE_OBJECT]: licensed(),
    [FEATURE_KEY.DELETE_OBJECT]: licensed(),
    // Anyone holding a public link or a valid signature; the service answers 404 for everything else.
    [FEATURE_KEY.PUBLIC_DOWNLOAD]: { isPublic: true },
    [FEATURE_KEY.SIGNED_DOWNLOAD]: { isPublic: true },
  },
};
