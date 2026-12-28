// Every git push and pull response passes through here, so what it says about ToolJet Database tables is heard
// wherever the call was made. Imports nothing, so both the services and the store can use it.

// The branch a call was made for; empty for the one in view.
export type GitTablesFrom = { branchId?: string; branchName?: string };
type Listener = (result: any, from: GitTablesFrom) => void;

const listeners = new Set<Listener>();

export const onGitTables = (listener: Listener) => {
  listeners.add(listener);
};

export const reportGitTables =
  (from: GitTablesFrom = {}) =>
  <T>(result: T): T => {
    if (result) listeners.forEach((listener) => listener(result, from));
    return result;
  };
