import { FEATURE_KEY } from '.';
import { MODULES } from '@modules/app/constants/modules';
import { FeaturesConfig } from '../types';
import { LICENSE_FIELD } from '@modules/licensing/constants';

export const FEATURES: FeaturesConfig = {
  [MODULES.APP_GIT]: {
    // Used for importing an application from git to any workspace
    // Audited as RESOURCE_PULL_COMMIT when the import finishes (GitSyncAuditService). The import sets request
    // audit fields as a side effect, so the per-request row is skipped.
    [FEATURE_KEY.GIT_CREATE_APP]: {
      license: LICENSE_FIELD.GIT_SYNC,
      skipAuditLogs: true,
    },
    // Used to fetch the latest git commit data for syncing the application
    [FEATURE_KEY.GIT_GET_APP]: {
      license: LICENSE_FIELD.GIT_SYNC,
    },
    // Used to fetch the latest git commit data for syncing the application by app name
    [FEATURE_KEY.GIT_GET_APP_BY_NAME]: {
      license: LICENSE_FIELD.GIT_SYNC,
    },
    // Used for listing all the application from GIT
    [FEATURE_KEY.GIT_GET_APPS]: {
      license: LICENSE_FIELD.GIT_SYNC,
    },
    // Used for getting latest app configs and creates an application if app is not already created
    [FEATURE_KEY.GIT_GET_APP_CONFIG]: {
      license: LICENSE_FIELD.GIT_SYNC,
    },
    // Push an application to git
    // Audited as RESOURCE_PUSH_COMMIT when the push finishes (GitSyncAuditService). The app export sets
    // request audit fields as a side effect, so the per-request row is skipped.
    [FEATURE_KEY.GIT_SYNC_APP]: {
      license: LICENSE_FIELD.GIT_SYNC,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
    },
    // Update the application with latest git commit. Audited as RESOURCE_PULL_COMMIT.
    [FEATURE_KEY.GIT_UPDATE_APP]: {
      license: LICENSE_FIELD.GIT_SYNC,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
    },
    // Rename app/version name
    [FEATURE_KEY.GIT_APP_VERSION_RENAME]: {
      license: LICENSE_FIELD.GIT_SYNC,
      shouldNotSkipPublicApp: true,
    },
    // Used for fetching app configs
    [FEATURE_KEY.GIT_FETCH_APP_CONFIGS]: {},

    // Used for fetching all branches from remote repo
    [FEATURE_KEY.GET_ALL_BRANCHES]: {
      license: LICENSE_FIELD.GIT_SYNC,
    },

    [FEATURE_KEY.CREATE_BRANCH]: {
      license: LICENSE_FIELD.GIT_SYNC,
      shouldNotSkipPublicApp: true,
    },
    [FEATURE_KEY.FETCH_PULL_REQUESTS]: {
      license: LICENSE_FIELD.GIT_SYNC,
    },
  },
};

// Note: It is pending to implement all the audit logs events for git sync features
