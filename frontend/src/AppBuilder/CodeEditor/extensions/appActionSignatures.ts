import type { Signature } from './types';

type Argument = Signature['args'][number];
type AppSignature = Signature & { choicesVerified?: true };
const arg = (name: string, type = 'any', optional = false, oneOf?: string[]): Argument => ({
  name,
  type,
  optional,
  ...(oneOf ? { oneOf } : {}),
});
const key = arg('key', 'string', true);
const queryName = arg('queryName', 'string', true);
const appAction = (name: string, says: string, args: Argument[] = []): AppSignature => ({
  name,
  says,
  args,
  deprecated: false,
  ...(args.some((argument) => argument.oneOf) ? { choicesVerified: true } : {}),
});

export const APP_ACTION_SIGNATURES: Record<string, AppSignature> = {
  runQuery: appAction('runQuery', 'Runs a query.', [queryName, arg('parameters', 'object', true)]),
  resetQuery: appAction('resetQuery', 'Resets a query to its initial state.', [queryName]),
  setVariable: appAction('setVariable', 'Sets an app variable.', [key, arg('value', 'any', true)]),
  getVariable: appAction('getVariable', 'Reads an app variable.', [key]),
  unsetAllVariables: appAction('unsetAllVariables', 'Clears all app variables.'),
  unSetVariable: appAction('unSetVariable', 'Clears an app variable.', [key]),
  showAlert: appAction('showAlert', 'Shows an alert.', [
    arg('alertType', 'string', true, ['success', 'error', 'info', 'warning']),
    arg('message', 'string', true),
  ]),
  logout: appAction('logout', 'Signs the current user out.'),
  showModal: appAction('showModal', 'Opens a modal on the current page.', [arg('modalName', 'string', true)]),
  closeModal: appAction('closeModal', 'Closes a modal on the current page.', [arg('modalName', 'string', true)]),
  setLocalStorage: appAction('setLocalStorage', 'Stores a value in this browser.', [key, arg('value', 'any', true)]),
  copyToClipboard: appAction('copyToClipboard', 'Copies a value to the clipboard.', [
    arg('contentToCopy', 'any', true),
  ]),
  goToApp: appAction('goToApp', 'Opens an app.', [arg('slug', 'string', true), arg('queryParams', 'array', true)]),
  generateFile: appAction('generateFile', 'Generates a file from data.', [
    arg('fileName', 'string'),
    arg('fileType', 'string', false, ['csv', 'plaintext', 'pdf']),
    arg('data'),
  ]),
  setPageVariable: appAction('setPageVariable', 'Sets a variable on the current page.', [
    key,
    arg('value', 'any', true),
  ]),
  getPageVariable: appAction('getPageVariable', 'Reads a variable on the current page.', [key]),
  unsetAllPageVariables: appAction('unsetAllPageVariables', 'Clears all variables on the current page.'),
  unsetPageVariable: appAction('unsetPageVariable', 'Clears a variable on the current page.', [key]),
  switchPage: appAction('switchPage', 'Opens a page in the app.', [
    arg('pageHandle', 'string'),
    arg('queryParams', 'array', true),
  ]),
  logInfo: appAction('logInfo', 'Writes an info entry to the Debugger.', [arg('log')]),
  log: appAction('log', 'Writes a log entry to the Debugger.', [arg('log')]),
  logError: appAction('logError', 'Writes an error to the Debugger.', [arg('log')]),
  toggleAppMode: appAction('toggleAppMode', 'Changes or toggles the app appearance.', [
    arg('value', 'string', true, ['light', 'dark']),
  ]),
  scrollComponentInToView: appAction('scrollComponentInToView', 'Scrolls a component into view.', [
    arg('componentName', 'string'),
    arg('eventObj', 'object', true),
  ]),
};

export const QUERY_FUNCTION_SIGNATURES: Record<string, Signature> = {
  run: appAction('run', 'Runs this query.', [arg('parameters', 'object', true), arg('callbackFns', 'object', true)]),
  reset: appAction('reset', 'Resets this query to its initial state.'),
  getData: appAction('getData', 'Reads the query result.'),
  getRawData: appAction('getRawData', 'Reads the query result before transformation.'),
  getloadingState: appAction('getloadingState', 'Shows whether the query is running.'),
};
