import { FEATURE_KEY } from './index';
import { MODULES } from '@modules/app/constants/modules';
import { LICENSE_FIELD } from '@modules/licensing/constants';
import { FeatureConfig } from '@modules/app/types';
import { FeaturesConfig } from '../types';

/** `actions` are the audit log actions the route can write; they fill the audit log's Actions filter. */
const audited = (actions: string[]) => (actions.length ? { auditLogsKey: actions[0], auditLogsKeys: actions } : {});

const licensed = (...actions: string[]): FeatureConfig => ({ license: LICENSE_FIELD.STORAGE, ...audited(actions) });

/** Reads stay open when the license lapses, so a workspace can still see and take out its files; writes are blocked. */
const readable = (...actions: string[]): FeatureConfig => audited(actions);

export const FEATURES: FeaturesConfig = {
  [MODULES.STORAGE]: {
    [FEATURE_KEY.GET_SETTINGS]: readable(),
    [FEATURE_KEY.UPDATE_SETTINGS]: licensed('STORAGE_SETTINGS_UPDATE'),
    // Admins only (the ability); reading it stays open after a lapse, like settings.
    [FEATURE_KEY.GET_CONNECTION]: readable(),
    [FEATURE_KEY.SAVE_CONNECTION]: licensed('STORAGE_CONNECTION_SAVE'),
    // Changes nothing, so it stays open after a lapse: an admin can still find out why files stopped loading.
    [FEATURE_KEY.TEST_CONNECTION]: readable(),
    // Open after a lapse: an admin can always let go of the bucket.
    [FEATURE_KEY.DELETE_CONNECTION]: readable('STORAGE_CONNECTION_DELETE'),
    [FEATURE_KEY.LIST_FILES]: readable(),
    [FEATURE_KEY.UPLOAD_FILE]: licensed('STORAGE_FILE_UPLOAD', 'STORAGE_FOLDER_CREATE'),
    [FEATURE_KEY.DOWNLOAD_FILE]: readable('STORAGE_FILE_DOWNLOAD'),
    // Open here, licensed in the service: making a file private must work after a lapse, rename and making public don't.
    [FEATURE_KEY.UPDATE_FILE]: readable('STORAGE_FILE_RENAME', 'STORAGE_FILE_MAKE_PUBLIC', 'STORAGE_FILE_MAKE_PRIVATE'),
    [FEATURE_KEY.DELETE_FILES]: licensed('STORAGE_FILE_DELETE'),
    [FEATURE_KEY.SET_FILES_PUBLIC]: readable('STORAGE_FILE_MAKE_PUBLIC', 'STORAGE_FILE_MAKE_PRIVATE'),
    // Anyone holding a public link or a valid signature; the service answers 404 for everything else.
    [FEATURE_KEY.PUBLIC_DOWNLOAD]: { isPublic: true },
    [FEATURE_KEY.SIGNED_DOWNLOAD]: { isPublic: true },
  },
};
