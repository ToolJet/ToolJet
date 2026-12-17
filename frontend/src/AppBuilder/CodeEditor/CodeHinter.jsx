import React from 'react';
import PropTypes from 'prop-types';
import { useResolveStore } from '@/_stores/resolverStore';
import { shallow } from 'zustand/shallow';
import './styles.scss';
import SingleLineCodeEditor from './SingleLineCodeEditor';
import MultiLineCodeEditor from './MultiLineCodeEditor';
import usePortal from '@/_hooks/use-portal';
import { PopupIcon, DeprecatedWorkspaceVariableAlert } from './CodehinterOverlayTriggers';
import TJDBCodeEditor from './TJDBHinter';
import { writeCodehinterPopupEditorDimensions } from '@/_helpers/codehinterPortalDimensions';

const CODE_EDITOR_TYPE = {
  fxEditor: SingleLineCodeEditor.EditorBridge,
  basic: SingleLineCodeEditor,
  multiline: MultiLineCodeEditor,
  extendedSingleLine: SingleLineCodeEditor,
  tjdbHinter: TJDBCodeEditor,
};

const CodeHinter = ({
  type = 'basic',
  initialValue,
  componentName,
  disabled,
  renderCopilot,
  setCodeEditorView,
  helpText,
  ...restProps
}) => {
  const darkMode = localStorage.getItem('darkMode') === 'true';

  const [isOpen, setIsOpen] = React.useState(false);

  const handleTogglePopupExapand = () => {
    const changeOpen = (newOpen) => {
      setIsOpen(newOpen);
      if (typeof restProps?.popOverCallback === 'function') restProps?.popOverCallback(newOpen);
    };

    if (!isOpen) {
      changeOpen(true);
    }

    return new Promise((resolve) => {
      const element = document.getElementsByClassName('portal-container');
      if (element) {
        const checkPortalExits = element[0]?.classList.contains(componentName);

        if (checkPortalExits === false) {
          const parent = element[0].parentNode;
          parent.removeChild(element[0]);
        }

        changeOpen(false);
        resolve();
      }
    }).then(() => {
      changeOpen(true);
      forceUpdate();
    });
  };
  const [, forceUpdate] = React.useReducer((x) => x + 1, 0);

  const onPortalDimensionsChange = React.useCallback((dims) => {
    writeCodehinterPopupEditorDimensions(dims);
  }, []);

  const RenderCodeEditor = CODE_EDITOR_TYPE[type];

  return (
    <>
      <RenderCodeEditor
        renderCopilot={renderCopilot}
        type={type}
        initialValue={initialValue}
        darkMode={darkMode}
        portalProps={{
          isOpen,
          setIsOpen,
          handleTogglePopupExapand,
          forceUpdate,
          onPortalDimensionsChange,
          canRefresh: restProps.canRefresh,
        }}
        componentName={componentName}
        disabled={disabled}
        setCodeEditorView={setCodeEditorView}
        {...restProps}
      />
      {helpText && <span className="codehinter-helper-text">{helpText}</span>}
    </>
  );
};

const Portal = ({ children, ...restProps }) => {
  const renderPortal = usePortal({ children, ...restProps });

  return <React.Fragment>{renderPortal}</React.Fragment>;
};

CodeHinter.Portal = Portal;
CodeHinter.PopupIcon = PopupIcon;
CodeHinter.DepericatedAlert = DeprecatedWorkspaceVariableAlert;

CodeHinter.propTypes = {
  type: PropTypes.string.isRequired,
  disabled: PropTypes.bool,
};

export default CodeHinter;
