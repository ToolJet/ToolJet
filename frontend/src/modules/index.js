/* Common styles */
import './common/resources/styles/common.styles.scss';
/* Modules */
import Appbuilder from './Appbuilder';
import AiBuilder from './AiBuilder';
import getAuditLogsRoutes from './auditLogs';
import getUsageAnalyticsRoutes from './usageAnalytics';
import auth from './auth';
import Dashboard from './dashboard';
import getDataSourcesRoutes from './dataSources/index';
import InstanceSettings from './InstanceSettings';
import onboarding from './onboarding';
import Settings from './Settings';
import Workflows from './workflows';
import Storage from './storage';
import Modules from './Modules';

export {
  onboarding,
  auth,
  InstanceSettings,
  Settings,
  Dashboard,
  Workflows,
  Storage,
  getDataSourcesRoutes,
  Appbuilder,
  getAuditLogsRoutes,
  getUsageAnalyticsRoutes,
  AiBuilder,
  Modules,
};

export { default as QueryLibrary } from './QueryLibrary';
