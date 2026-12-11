import React from 'react';
import cx from 'classnames';
import SlugInput from './SlugInput';
import CanvasSettings from './CanvasSettings';
import AppExport from './AppExport';
import AppSaveAsTemplate from './AppSaveAsTemplate';
import useStore from '@/AppBuilder/_stores/store';
import AppModeToggle from './AppModeToggle';
import ThemeSelect from '@/modules/Appbuilder/components/ThemeSelect';
import QueryCacheClear from '@/modules/Appbuilder/components/QueryCacheClear';
import MaintenanceMode from './MaintenanceMode';
import GlobalSettingsHeader from './GlobalSettingsHeader';
import { ModuleProvider } from '@/AppBuilder/_contexts/ModuleContext';
import Accordion from '@/_ui/Accordion';
import './styles.scss';
import { useCodeMode } from '@/AppBuilder/_helpers/codeModeHooks';

const GlobalSettings = ({ darkMode, onClose, onBackToSearch, isModuleEditor = false }) => {
  const shouldFreeze = useStore((state) => state.getShouldFreeze());
  const codeMode = useCodeMode();

  const canvasStylesContent = (
    <>
      {!codeMode && <CanvasSettings darkMode={darkMode} isModuleEditor={isModuleEditor} />}
      <AppModeToggle darkMode={darkMode} isModuleEditor={isModuleEditor} />
      <ThemeSelect darkMode={darkMode} />
    </>
  );

  const accordionItems = [
    {
      title: codeMode ? 'Theme' : 'Canvas styles',
      isOpen: true,
      children: canvasStylesContent,
    },
  ];

  return (
    <ModuleProvider moduleId={'canvas'}>
      <div className={cx('global-settings-panel', { 'dark-theme': darkMode })}>
        {/* Header */}
        <GlobalSettingsHeader darkMode={darkMode} onClose={onClose} onBackToSearch={onBackToSearch} />

        {/* The body scrolls, so its scrollbar never moves the pinned header's close button. */}
        <div className="global-settings-body">
          {/* Main Content Section */}
          <div className="global-settings-main-content">
            {/* Slug and maintenance mode are app-launch concepts that do not apply to modules */}
            {!isModuleEditor && (
              <>
                <SlugInput />
                <MaintenanceMode darkMode={darkMode} />
              </>
            )}
            <AppExport darkMode={darkMode} isModuleEditor={isModuleEditor} />
            {!isModuleEditor && <AppSaveAsTemplate darkMode={darkMode} />}
            <QueryCacheClear darkMode={darkMode} />
          </div>

          {/* Canvas Styles Accordion */}
          <div className={cx('global-settings-accordion', { disabled: shouldFreeze })}>
            <Accordion items={accordionItems} />
          </div>
        </div>
      </div>
    </ModuleProvider>
  );
};

export default GlobalSettings;
