import { FEATURE_KEY } from './index';
import { MODULES } from '@modules/app/constants/modules';
import { LICENSE_FIELD } from '@modules/licensing/constants';
import { FeaturesConfig } from '../types';

export const FEATURES: FeaturesConfig = {
  [MODULES.FOLDER]: {
    [FEATURE_KEY.CREATE_FOLDER]: {},
    [FEATURE_KEY.UPDATE_FOLDER]: {},
    [FEATURE_KEY.DELETE_FOLDER]: {},
    [FEATURE_KEY.CREATE_APP_FOLDER_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      audit: { action: 'app_folder.created', target: { type: 'app_folder', id: 'response.id' } },
    },
    [FEATURE_KEY.LIST_APP_FOLDERS_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      audit: { skip: 'read' },
    },
    [FEATURE_KEY.GET_APP_FOLDER_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      audit: { skip: 'read' },
    },
    [FEATURE_KEY.UPDATE_APP_FOLDER_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      audit: { action: 'app_folder.updated', target: { type: 'app_folder', id: 'params.folderIdentifier' } },
    },
    [FEATURE_KEY.DELETE_APP_FOLDER_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      audit: {
        action: 'app_folder.deleted',
        target: { type: 'app_folder', id: 'params.folderIdentifier' },
        after: 'none',
      },
    },
    [FEATURE_KEY.CREATE_MODULE_FOLDER_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      audit: { action: 'module_folder.created', target: { type: 'module_folder', id: 'response.id' } },
    },
    [FEATURE_KEY.LIST_MODULE_FOLDERS_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      audit: { skip: 'read' },
    },
    [FEATURE_KEY.GET_MODULE_FOLDER_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      audit: { skip: 'read' },
    },
    [FEATURE_KEY.UPDATE_MODULE_FOLDER_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      audit: { action: 'module_folder.updated', target: { type: 'module_folder', id: 'params.folderIdentifier' } },
    },
    [FEATURE_KEY.DELETE_MODULE_FOLDER_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      audit: {
        action: 'module_folder.deleted',
        target: { type: 'module_folder', id: 'params.folderIdentifier' },
        after: 'none',
      },
    },
    [FEATURE_KEY.CREATE_WORKFLOW_FOLDER_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      audit: { action: 'workflow_folder.created', target: { type: 'workflow_folder', id: 'response.id' } },
    },
    [FEATURE_KEY.LIST_WORKFLOW_FOLDERS_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      audit: { skip: 'read' },
    },
    [FEATURE_KEY.GET_WORKFLOW_FOLDER_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      audit: { skip: 'read' },
    },
    [FEATURE_KEY.UPDATE_WORKFLOW_FOLDER_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      audit: { action: 'workflow_folder.updated', target: { type: 'workflow_folder', id: 'params.folderIdentifier' } },
    },
    [FEATURE_KEY.DELETE_WORKFLOW_FOLDER_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      audit: {
        action: 'workflow_folder.deleted',
        target: { type: 'workflow_folder', id: 'params.folderIdentifier' },
        after: 'none',
      },
    },
  },
};
