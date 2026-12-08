import { FEATURE_KEY } from './index';
import { MODULES } from '@modules/app/constants/modules';
import { LICENSE_FIELD } from '@modules/licensing/constants';
import { FeatureConfig } from '@modules/app/types';
import { FeaturesConfig } from '../types';

const licensed = (): FeatureConfig => ({ license: LICENSE_FIELD.STORAGE });

/** Reads stay open when the license lapses, so a workspace can still see and take out its files; writes are blocked. */
const readable = (): FeatureConfig => ({});

export const FEATURES: FeaturesConfig = {
  [MODULES.STORAGE]: {
    [FEATURE_KEY.GET_SETTINGS]: readable(),
    [FEATURE_KEY.UPDATE_SETTINGS]: licensed(),
    // Admins only (the ability); reading it stays open after a lapse, like settings.
    [FEATURE_KEY.GET_CONNECTION]: readable(),
    [FEATURE_KEY.SAVE_CONNECTION]: licensed(),
    // Changes nothing, so it stays open after a lapse: an admin can still find out why files stopped loading.
    [FEATURE_KEY.TEST_CONNECTION]: readable(),
    // Open after a lapse: an admin can always let go of the bucket.
    [FEATURE_KEY.DELETE_CONNECTION]: readable(),
    [FEATURE_KEY.LIST_FILES]: readable(),
    [FEATURE_KEY.UPLOAD_FILE]: licensed(),
    [FEATURE_KEY.DOWNLOAD_FILE]: readable(),
    // Open here, licensed in the service: making a file private must work after a lapse, rename and making public don't.
    [FEATURE_KEY.UPDATE_FILE]: readable(),
    [FEATURE_KEY.DELETE_FILES]: licensed(),
    [FEATURE_KEY.SET_FILES_PUBLIC]: readable(),
    // Anyone holding a public link or a valid signature; the service answers 404 for everything else.
    [FEATURE_KEY.PUBLIC_DOWNLOAD]: { isPublic: true },
    [FEATURE_KEY.SIGNED_DOWNLOAD]: { isPublic: true },
  },
};
