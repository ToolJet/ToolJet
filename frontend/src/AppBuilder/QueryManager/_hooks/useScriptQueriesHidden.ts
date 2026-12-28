import useStore from '@/AppBuilder/_stores/store';
import { useModuleContext } from '@/AppBuilder/_contexts/ModuleContext';
import * as isolationConfig from '@ee/modules/CodeMode/AppBuilder/Widgets/LibraryComponent/isolation/isolationConfig';

/** Query kinds that run their author's code on the page. */
export const SCRIPT_QUERY_KINDS = new Set(['runjs', 'runpy']);

/**
 * Whether the query panel hides RunJS, RunPy and transformations. A React builder app refuses to run them wherever it
 * runs strict (strictMode.ts), so the panel doesn't offer them where the released app would refuse them: a query that
 * only runs in the editor is no use to the app's viewers. Visual apps, and CE (no isolation module), never hide them.
 */
export const useScriptQueriesHidden = (): boolean => {
  const { moduleId } = useModuleContext();
  const codeApp = useStore((state: any) => state.appStore?.modules?.[moduleId]?.app?.buildMode === 'code');
  return codeApp && !!isolationConfig.strictInMode?.('view');
};
