import { ResourceType } from './index';

export const DEFAULT_GRANULAR_PERMISSIONS_NAME = {
  [ResourceType.APP]: 'Apps',
  [ResourceType.DATA_SOURCE]: 'Data sources',
  [ResourceType.WORKFLOWS]: 'Workflows',
  [ResourceType.FOLDER]: 'App folders',
  [ResourceType.MODULE]: 'Modules',
  [ResourceType.WORKFLOW_FOLDER]: 'Workflow folders',
  [ResourceType.MODULE_FOLDER]: 'Module folders',
  [ResourceType.DATA_SOURCE_FOLDER]: 'Data source folders',
  [ResourceType.TOOLJET_DB_TABLE]: 'ToolJet Database',
};
