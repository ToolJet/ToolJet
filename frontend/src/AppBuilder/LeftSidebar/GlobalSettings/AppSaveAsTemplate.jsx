import React, { useState } from 'react';
import cx from 'classnames';
import { Button } from '@/components/ui/Button/Button';
import SaveAsTemplateModal from '@/HomePage/SaveAsTemplateModal';
import useStore from '@/AppBuilder/_stores/store';
import { shallow } from 'zustand/shallow';
import { useModuleContext } from '@/AppBuilder/_contexts/ModuleContext';

// Editor entry point for Save as template; the dashboard card menu opens the same modal. The version open in the
// editor is preselected.
const AppSaveAsTemplate = ({ darkMode }) => {
  const { moduleId } = useModuleContext();
  const { app, currentVersionId } = useStore(
    (state) => ({
      app: state.appStore.modules[moduleId].app,
      currentVersionId: state.currentVersionId,
    }),
    shallow
  );
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      {isOpen && (
        <SaveAsTemplateModal
          show
          app={{ ...app, name: app.appName }}
          defaultVersionId={currentVersionId}
          closeModal={() => setIsOpen(false)}
          darkMode={darkMode}
        />
      )}
      <div className={cx({ 'dark-theme': darkMode })}>
        <Button
          variant="outline"
          className={cx('app-export-btn')}
          onClick={() => setIsOpen(true)}
          data-cy="save-as-template-button"
        >
          Save as template
        </Button>
      </div>
    </>
  );
};

export default AppSaveAsTemplate;
