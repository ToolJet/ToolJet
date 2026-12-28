export const ActionTypes = [
  {
    name: 'Run query',
    id: 'run-query',
    options: [{ queryId: '' }],
    group: 'run-action',
  },
  {
    name: 'Refresh Query Cache',
    id: 'refresh-query-cache',
    options: [{ queryId: '' }],
    group: 'run-action',
  },
  {
    name: 'Reset query',
    id: 'reset-query',
    options: [{ queryId: '' }],
    group: 'run-action',
  },
  {
    name: 'Abort query',
    id: 'abort-query',
    options: [{ queryId: '' }],
    group: 'run-action',
  },
  {
    name: 'Show Alert',
    id: 'show-alert',
    options: [{ name: 'message', type: 'text', default: 'Message !' }],
    group: 'run-action',
  },
  {
    name: 'Control component',
    id: 'control-component',
    options: [
      { name: 'component', type: 'text', default: '' },
      { name: 'action', type: 'text', default: '' },
    ],
    group: 'control-component',
  },
  {
    name: 'Show modal',
    id: 'show-modal',
    options: [{ name: 'modal', type: 'text', default: '' }],
    group: 'control-component',
  },
  {
    name: 'Close modal',
    id: 'close-modal',
    options: [{ name: 'modal', type: 'text', default: '' }],
    group: 'control-component',
  },
  {
    name: 'Set table page',
    id: 'set-table-page',
    options: [
      {
        name: 'table',
        type: 'text',
        default: '',
      },
      { name: 'pageIndex', type: 'text', default: '{{1}}' },
    ],
    group: 'control-component',
  },
  {
    name: 'Scroll component into view',
    id: 'scroll-component-into-view',
    options: [
      { name: 'componentId', type: 'text', default: '' },
      { name: 'scrollBehavior', type: 'text', default: 'smooth' },
      { name: 'scrollBlock', type: 'text', default: 'nearest' },
    ],
    group: 'control-component',
  },
  {
    name: 'Switch page',
    id: 'switch-page',
    options: [{ name: 'page', type: 'text', default: '' }],
    group: 'navigation',
  },
  {
    name: 'Go to app',
    id: 'go-to-app',
    options: [
      { name: 'app', type: 'text', default: '' },
      { name: 'queryParams', type: 'code', default: '[]' },
    ],
    group: 'navigation',
  },
  {
    name: 'Open webpage',
    id: 'open-webpage',
    options: [{ name: 'url', type: 'text', default: 'https://example.com' }],
    group: 'navigation',
  },
  {
    name: 'Set page variable',
    id: 'set-page-variable',
    options: [
      { name: 'key', type: 'code', default: '' },
      { name: 'value', type: 'code', default: '' },
    ],
    group: 'variable',
  },
  {
    name: 'Unset page variable',
    id: 'unset-page-variable',
    options: [
      { name: 'key', type: 'code', default: '' },
      { name: 'value', type: 'code', default: '' },
    ],
    group: 'variable',
  },
  {
    name: 'Unset all page variables',
    id: 'unset-all-page-variables',
    group: 'variable',
  },
  {
    name: 'Set variable',
    id: 'set-custom-variable',
    options: [
      { name: 'key', type: 'code', default: '' },
      { name: 'value', type: 'code', default: '' },
    ],
    group: 'variable',
  },
  {
    name: 'Unset variable',
    id: 'unset-custom-variable',
    options: [{ name: 'key', type: 'code', default: '' }],
    group: 'variable',
  },
  {
    name: 'Unset all variables',
    id: 'unset-all-custom-variables',
    group: 'variable',
  },
  {
    name: 'Logout',
    id: 'logout',
    group: 'other',
  },
  {
    name: 'Generate file',
    id: 'generate-file',
    options: [
      { name: 'fileType', type: 'text', default: '' },
      { name: 'fileName', type: 'text', default: '' },
      { name: 'data', type: 'code', default: '{{[]}}' },
    ],
    group: 'other',
  },
  {
    name: 'Set local storage',
    id: 'set-localstorage-value',
    options: [
      { name: 'key', type: 'code', default: '' },
      { name: 'value', type: 'code', default: '' },
    ],
    group: 'other',
  },
  {
    name: 'Copy to clipboard',
    id: 'copy-to-clipboard',
    options: [{ name: 'copy-to-clipboard', type: 'text', default: '' }],
    group: 'other',
  },
  {
    name: 'Toggle app mode',
    id: 'toggle-app-mode',
    options: [{ name: 'appMode', type: 'text', default: '' }],
    group: 'other',
  },
];

// Share definition labels between Traces and Performance without exposing resolved action values.
const actionNames = new Map(ActionTypes.map(({ id, name }) => [id, name]));
export const getActionName = (actionId) => actionNames.get(actionId) ?? actionId ?? 'Action';

// Refresh is an editor choice, persisted as a normal query run with its existing flag.
// Keeping the execution contract preserves query parameters, references and saved apps.
export const getEventActionId = (event) =>
  event.actionId === 'run-query' && event.refreshCache === true ? 'refresh-query-cache' : event.actionId;

export const getEventActionChanges = (actionId) =>
  actionId === 'refresh-query-cache'
    ? { actionId: 'run-query', refreshCache: true }
    : { actionId, refreshCache: undefined };

// Events built outside the Event Manager (e.g. Table button labels) can carry the alias id itself.
export const normalizeEventAction = (event) =>
  event?.actionId === 'refresh-query-cache' ? { ...event, ...getEventActionChanges(event.actionId) } : event;

// Refresh Query Cache is offered only while it can do something (license and a query with caching on).
// Without it, the action is left out and a saved refresh event shows as the plain Run query it runs as.
export const getAvailableActionTypes = (refreshAvailable) =>
  refreshAvailable ? ActionTypes : ActionTypes.filter((action) => action.id !== 'refresh-query-cache');

export const getDisplayedActionId = (event, refreshAvailable) =>
  refreshAvailable ? getEventActionId(event) : normalizeEventAction(event).actionId;
