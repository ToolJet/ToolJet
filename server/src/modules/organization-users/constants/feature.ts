import { FEATURE_KEY } from '.';
import { MODULES } from '@modules/app/constants/modules';
import { FeaturesConfig } from '../types';
import { LICENSE_FIELD } from '@modules/licensing/constants';

export const FEATURES: FeaturesConfig = {
  [MODULES.ORGANIZATION_USER]: {
    [FEATURE_KEY.SUGGEST_USERS]: {},
    [FEATURE_KEY.VIEW_ALL_USERS]: {},
    [FEATURE_KEY.USER_ARCHIVE_ALL]: {
      isSuperAdminFeature: true,
      auditLogsKey: 'USER_ARCHIVE',
    },
    [FEATURE_KEY.USER_ARCHIVE]: {
      auditLogsKey: 'USER_ARCHIVE',
    },
    [FEATURE_KEY.USER_INVITE]: {
      auditLogsKey: 'USER_INVITE',
    },
    [FEATURE_KEY.USER_BULK_UPLOAD]: {},
    [FEATURE_KEY.USER_UNARCHIVE]: {
      auditLogsKey: 'USER_UNARCHIVE',
    },
    [FEATURE_KEY.USER_UNARCHIVE_ALL]: {
      isSuperAdminFeature: true,
      auditLogsKey: 'USER_UNARCHIVE',
    },
    [FEATURE_KEY.USER_UPDATE]: {},
    [FEATURE_KEY.UPDATE_USER_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      // Reload: the response leaves out the write-only password, so only a reload sees it change.
      audit: { action: 'user.updated', target: { type: 'user', id: 'params.userIdentifier' }, after: 'reload' },
    },
    [FEATURE_KEY.ARCHIVE_USER_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      audit: { action: 'user.archived', target: { type: 'user', id: 'params.userIdentifier' }, after: 'reload' },
    },
    [FEATURE_KEY.UNARCHIVE_USER_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      audit: { action: 'user.unarchived', target: { type: 'user', id: 'params.userIdentifier' }, after: 'reload' },
    },
  },
};
