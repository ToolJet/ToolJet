import { isWorkflowsFeatureEnabled } from '@/modules/common/helpers/utils';
import { DATA_QUERY_EVENTS_META } from './dataQueryEvents';

const allStaticDataSources = [
  { kind: 'restapi', id: 'null', name: 'REST API', shortName: 'REST API' },
  { kind: 'runjs', id: 'runjs', name: 'Run JavaScript code', shortName: 'JavaScript' },
  { kind: 'runpy', id: 'runpy', name: 'Run Python code', shortName: 'Python' },
  { kind: 'tooljetdb', id: 'null', name: 'ToolJet Database', shortName: 'ToolJet DB' },
  { kind: 'tooljetstorage', id: 'null', name: 'ToolJet Storage', shortName: 'ToolJet Storage' },
  { kind: 'workflows', id: 'null', name: 'Run Workflow', shortName: 'Workflows' },
  { kind: 'library', id: 'null', name: 'Query library', shortName: 'Query library' },
];

// A query library can't contain these: libraries nest nothing, Python/workflows have no library runtime, and
// Storage's upload and link rules assume an app (a workflow can run a library query).
export const LIBRARY_UNSUPPORTED_KINDS = ['library', 'runpy', 'workflows', 'tooljetstorage'];

export const staticDataSources = allStaticDataSources.filter(
  (source) => source.kind !== 'workflows' || isWorkflowsFeatureEnabled()
);

export const tabs = ['JSON', 'Raw'];

export const getTheme = (darkMode) => {
  return {
    scheme: 'bright',
    author: 'chris kempson (http://chriskempson.com)',
    base00: darkMode ? '#272822' : '#000000',
    base01: '#303030',
    base02: '#505050',
    base03: '#b0b0b0',
    base04: '#d0d0d0',
    base05: '#e0e0e0',
    base06: '#f5f5f5',
    base07: '#ffffff',
    base08: '#fb0120',
    base09: '#fc6d24',
    base0A: '#fda331',
    base0B: '#a1c659',
    base0C: '#76c7b7',
    base0D: '#6fb3d2',
    base0E: '#d381c3',
    base0F: '#be643c',
  };
};

export const customToggles = {
  runOnPageLoad: {
    dataCy: 'run-on-app-load',
    action: 'runOnPageLoad',
    label: 'Run this query on application load',
    translatedLabel: 'editor.queryManager.runQueryOnApplicationLoad',
  },
  runOnDependencyChange: {
    dataCy: 'run-on-dependency-change',
    action: 'runOnDependencyChange',
    label: 'Run this query on dependency change',
    translatedLabel: 'editor.queryManager.runOnDependencyChange',
  },
  runPeriodically: {
    dataCy: 'run-query-periodically',
    action: 'runPeriodically',
    label: 'Run this query periodically',
    translatedLabel: 'editor.queryManager.runQueryPeriodically',
    fx: true,
    fxKey: 'runPeriodicallyFx',
  },
  requestConfirmation: {
    dataCy: 'confirmation-before-run',
    action: 'requestConfirmation',
    label: 'Request confirmation before running query',
    translatedLabel: 'editor.queryManager.confirmBeforeQueryRun',
    fx: true,
    fxKey: 'requestConfirmationFx',
  },
  showSuccessNotification: {
    dataCy: 'notification-on-success',
    action: 'showSuccessNotification',
    label: 'Show notification on success',
    translatedLabel: 'editor.queryManager.notificationOnSuccess',
  },
};

export const RestAPIToggles = {
  retryOnNetworkError: {
    dataCy: 'retry-on-network-error',
    action: 'retry_network_errors', // This is the key for restapi query options
    label: 'Retry on network errors',
    subLabel:
      'By default, ToolJet tries to hit the API endpoint 3 times before declaring the query failed as the server did not respond.',
    translatedLabel: 'editor.queryManager.retryOnNetworkError',
  },
};

export const mockDataQueryAsComponent = (events) => {
  return {
    component: { component: { definition: { events: events } } },
    componentMeta: {
      events: DATA_QUERY_EVENTS_META,
    },
  };
};

export const schemaUnavailableOptions = {
  restapi: {
    method: 'get',
    url: '',
    url_params: [],
    headers: [],
    cookies: [],
    body: [],
    json_body: null,
    body_toggle: false,
    retry_network_errors: null,
  },
  stripe: {},
  tooljetdb: {
    operation: '',
  },
  runjs: {
    code: '',
    parameters: [],
  },
  runpy: {},
  workflows: {},
  library: { inputs: {} },
};

const allDefaultSources = {
  restapi: { kind: 'restapi', id: 'null', name: 'REST API' },
  runjs: { kind: 'runjs', id: 'runjs', name: 'Run JavaScript code' },
  tooljetdb: { kind: 'tooljetdb', id: 'null', name: 'ToolJet Database' },
  tooljetstorage: { kind: 'tooljetstorage', id: 'null', name: 'ToolJet Storage' },
  runpy: { kind: 'runpy', id: 'runpy', name: 'Run Python code' },
  workflows: { kind: 'workflows', id: 'null', name: 'Run Workflow' },
  library: { kind: 'library', id: 'null', name: 'Query library' },
};

export const defaultSources = isWorkflowsFeatureEnabled()
  ? allDefaultSources
  : Object.fromEntries(Object.entries(allDefaultSources).filter(([key]) => key !== 'workflows'));

export const workflowDefaultSources = {
  ...defaultSources,
  'If condition': { kind: 'if', id: 'if', name: 'If condition' },
  Response: { kind: 'response', id: 'response', name: 'Response' },
  Loop: { kind: 'loop', id: 'loop', name: 'Loop' },
  Agent: { kind: 'agent', id: 'agent', name: 'Agent' },
};

// Query kinds where abort is unavailable. These execute outside fetch() so AbortController
// cannot cancel the underlying work — runjs/runpy run in-browser, workflows use SSE.
// Used by AbortButton (to hide it) and QueryKeyHooks (to disable Cmd+. shortcut).
export const ABORT_UNSUPPORTED_KINDS = new Set(['runjs', 'runpy', 'workflows']);

// Datasource kinds the AI can write queries and transformations for. Kinds outside this list (e.g.
// restapi, tooljetdb) are rejected by the agent, so every AI entry point must be gated on it —
// otherwise the button is a guaranteed failure.
// Kinds with no transformation layer at all — their query editor hides the Transformation tab, so
// nothing (the "✨", the "@query.transformation" mention) may offer to write one for them.
export const TRANSFORMATION_DISABLED_KINDS = new Set(['runjs', 'runpy', 'workflows']);

export const AI_QUERY_SUPPORTED_KINDS = [
  'postgresql',
  'fujitsupostgres',
  'openapi',
  'gmail',
  'googlecalendar',
  'mongodb',
  'bigquery',
  'mysql',
  'mssql',
  'snowflake',
  'openai',
  'runjs',
  'databricks',
  'servicenow',
  'quickbooks',
  'hubspot',
];

// ToolJet-synthesized query error kinds (errorData.data.type); mirrors server TJ_QUERY_ERROR_TYPE
export const TJ_QUERY_ERROR_TYPE = {
  UNAUTHORIZED: 'tj-401', // app-level Query Access denied
  FORBIDDEN: 'tj-403', // data-source query-run restricted
};
