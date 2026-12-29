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

// A push that git is ahead of asks whether to go without its tables. The store answers, through its dialog.
export type TablesBehind = {
  tables: string[];
  overwrites: { name: string; type: 'app' | 'module' | 'workflow' }[];
};
type Asker = (behind: TablesBehind) => Promise<boolean>;

let asker: Asker | undefined;

export const onTablesBehind = (next: Asker) => {
  asker = next;
};

/** The answer to a refused push, or undefined when it failed for another reason or nothing can ask. */
export const askAboutTablesBehind = (error: any): Promise<boolean> | undefined => {
  if (error?.statusCode !== 409 || !asker) return undefined;
  let behind;
  try {
    behind = JSON.parse(error?.data?.message);
  } catch {
    return undefined;
  }
  return behind?.code === 'TABLES_BEHIND' ? asker(behind) : undefined;
};
