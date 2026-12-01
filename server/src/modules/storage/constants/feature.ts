import { FEATURE_KEY } from './index';
import { MODULES } from '@modules/app/constants/modules';
import { LICENSE_FIELD } from '@modules/licensing/constants';
import { FeatureConfig } from '@modules/app/types';
import { FeaturesConfig } from '../types';

const licensed = (key: FEATURE_KEY): FeatureConfig => ({
  license: LICENSE_FIELD.STORAGE,
  auditLogsKey: `STORAGE_${key}`,
});

/** Reads stay open when the license lapses, so a workspace can still see and take out its files; writes are blocked. */
const readable = (key: FEATURE_KEY): FeatureConfig => ({ auditLogsKey: `STORAGE_${key}` });

export const FEATURES: FeaturesConfig = {
  [MODULES.STORAGE]: {
    [FEATURE_KEY.GET_SETTINGS]: readable(FEATURE_KEY.GET_SETTINGS),
    [FEATURE_KEY.UPDATE_SETTINGS]: licensed(FEATURE_KEY.UPDATE_SETTINGS),
    [FEATURE_KEY.LIST_BUCKETS]: readable(FEATURE_KEY.LIST_BUCKETS),
    [FEATURE_KEY.CREATE_BUCKET]: licensed(FEATURE_KEY.CREATE_BUCKET),
    [FEATURE_KEY.UPDATE_BUCKET]: licensed(FEATURE_KEY.UPDATE_BUCKET),
    [FEATURE_KEY.DELETE_BUCKET]: licensed(FEATURE_KEY.DELETE_BUCKET),
    [FEATURE_KEY.LIST_OBJECTS]: readable(FEATURE_KEY.LIST_OBJECTS),
    [FEATURE_KEY.UPLOAD_OBJECT]: licensed(FEATURE_KEY.UPLOAD_OBJECT),
    [FEATURE_KEY.DOWNLOAD_OBJECT]: readable(FEATURE_KEY.DOWNLOAD_OBJECT),
    [FEATURE_KEY.UPDATE_OBJECT]: licensed(FEATURE_KEY.UPDATE_OBJECT),
    [FEATURE_KEY.DELETE_OBJECT]: licensed(FEATURE_KEY.DELETE_OBJECT),
    // Anyone holding a public link or a valid signature; the service answers 404 for everything else.
    [FEATURE_KEY.PUBLIC_DOWNLOAD]: { isPublic: true },
    [FEATURE_KEY.SIGNED_DOWNLOAD]: { isPublic: true },
  },
};
