import React from 'react';
import { toast } from 'react-hot-toast';
import useStore from '@/AppBuilder/_stores/store';
import { ToolTip } from '@/_components';
import { Button as ButtonComponent } from '@/components/ui/Button/Button';
import { openCodeEditorTabWindow } from './codeEditorTabWindows';
import { getQueryCodeField } from './queryCodeFields';

// Opens the selected query's code editor (RunJS, RunPython, SQL) in a new browser tab.
const OpenCodeEditorTabButton = () => {
  const queryId = useStore((state) => state.queryPanel.selectedQuery?.id);
  const kind = useStore((state) => state.queryPanel.selectedQuery?.kind);
  const openCodeEditorTab = useStore((state) => state.queryPanel.openCodeEditorTab);
  // Hidden in the React builder: a run started in the tab shows its result back in this tab's
  // preview, not in the tab. Offer it again once results follow the tab.
  const isCodeApp = useStore((state) => state.appStore?.modules?.canvas?.app?.buildMode === 'code');

  if (!queryId || !getQueryCodeField(kind) || isCodeApp) return null;

  const onClick = () => {
    if (openCodeEditorTabWindow(queryId)) openCodeEditorTab(queryId);
    else toast.error('Your browser blocked the new tab. Allow pop-ups for this site and try again.');
  };

  return (
    <ToolTip message="Open code editor in a new tab" placement="top" trigger={['hover']} show={true}>
      <span>
        <ButtonComponent
          isLucid
          size="small"
          variant="ghost"
          onClick={onClick}
          leadingIcon="external-link"
          iconOnly
          aria-label="Open code editor in a new tab"
          data-cy="query-open-code-editor-tab"
        />
      </span>
    </ToolTip>
  );
};

export default OpenCodeEditorTabButton;
