import React, { useSyncExternalStore } from 'react';
import useStore from '@/AppBuilder/_stores/store';
import { ignoredWarningsFor, warningPreferences } from '@/AppBuilder/CodeEditor/extensions/warningPreferences';
import {
  isLiveWarningEntity,
  resetBindingWarningIgnores,
  setBindingWarnings,
} from '@/AppBuilder/CodeEditor/extensions/warningActions';

const BindingWarningControls = () => {
  const app = useStore((state) => state.appStore.modules.canvas?.app);
  const pages = useStore((state) => state.modules.canvas.pages);
  const queries = useStore((state) => state.dataQuery.queries.modules.canvas);
  const appId = app?.appId;
  const meta = { appId, buildMode: app?.buildMode || 'visual' };
  const preferences = useSyncExternalStore(warningPreferences.subscribe, warningPreferences.getSnapshot);
  const ignoredCount = ignoredWarningsFor(preferences, appId).filter(
    ({ entity }) => !entity || isLiveWarningEntity(entity, pages ?? [], queries ?? [])
  ).length;

  return (
    <div className="runtime-debugger__binding-warnings">
      <label>
        <input
          type="checkbox"
          role="switch"
          checked={preferences.warningsOn}
          onChange={(event) => setBindingWarnings(meta, event.target.checked)}
        />
        Binding warnings
      </label>
      {ignoredCount > 0 && (
        <>
          <span>{ignoredCount} ignored</span>
          <button type="button" onClick={() => resetBindingWarningIgnores(meta)}>
            Reset
          </button>
        </>
      )}
    </div>
  );
};

export default BindingWarningControls;
