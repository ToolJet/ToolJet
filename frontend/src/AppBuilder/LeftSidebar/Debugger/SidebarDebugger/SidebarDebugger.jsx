import React, { useState } from 'react';
import SidebarDebuggerTabs from './SidebarDebuggerTabs';
import SidebarDebuggerHeader from './SidebarDebuggerHeader';
import useStore from '@/AppBuilder/_stores/store';
import { fetchEdition } from '@/modules/common/helpers/utils';
import config from 'config';

export const LeftSidebarDebugger = ({ darkMode, errors, clearErrorLogs, onClose, allLog }) => {
  const [activeTab, setActiveTab] = useState('allLog');
  const isCodeApp = useStore((state) => state.appStore.modules.canvas?.app?.buildMode === 'code');
  const showTests = isCodeApp && fetchEdition(config) !== 'ce';

  return (
    <div>
      <SidebarDebuggerHeader
        darkMode={darkMode}
        onClear={clearErrorLogs}
        onClose={onClose}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        showTests={showTests}
      />
      <SidebarDebuggerTabs darkMode={darkMode} errors={errors} allLog={allLog} activeTab={activeTab} />
    </div>
  );
};
