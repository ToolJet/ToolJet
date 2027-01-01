/* eslint-disable import/no-unresolved */
import React from 'react';
import { openSearchPanel } from '@codemirror/search';
import './SearchBox.scss';
import Tooltip from 'react-bootstrap/Tooltip';
import OverlayTrigger from 'react-bootstrap/OverlayTrigger';
import { isNumber } from 'lodash';
import { Alert } from '@/_ui/Alert/Alert';
import { Button as ButtonComponent } from '@/components/ui/Button/Button.jsx';

export const CodeHinterBtns = ({ view, isPanelOpen, copilotBtnSlot }) => {
  return (
    <div
      className="d-flex tw-flex-col align-items-end tw-gap-[2.5px] w-100 position-absolute tw-pt-[4px] tw-pr-[4px]"
      style={{ top: isPanelOpen ? '44px' : 0 }}
    >
      {!isPanelOpen && (
        <ButtonComponent
          iconOnly
          isLucid
          leadingIcon="search"
          size="medium"
          variant="outline"
          aria-label="Open search panel"
          className="codehinter-search-btn"
          onClick={() => openSearchPanel(view)}
        />
      )}
      {copilotBtnSlot}
    </div>
  );
};

export const PopupIcon = ({ callback, icon, tip, position, isMultiEditor = false, isQueryManager = false }) => {
  const size = 16;
  const topRef = isNumber(position?.height) ? Math.floor(position?.height) - 30 : 32;
  let top = topRef > 32 ? topRef : 0;
  // for query manager we allow the height of query manager to be dynamic, so we need to render the popup icon at the bottom of code editor
  const renderAtBottom = isQueryManager && (isMultiEditor || topRef > 32);

  return (
    <div
      className="d-flex justify-content-end w-100 position-absolute codehinter-popup-icon"
      style={renderAtBottom ? { bottom: '30px' } : { top: top }}
    >
      <OverlayTrigger
        trigger={['hover', 'focus']}
        placement="top"
        delay={{ show: 800, hide: 100 }}
        overlay={<Tooltip id="button-tooltip">{tip}</Tooltip>}
      >
        <img
          style={{ zIndex: 10000 }}
          className="svg-icon m-2 popup-btn"
          src={`assets/images/icons/${icon}.svg`}
          width={size}
          height={size}
          onClick={(e) => {
            e.stopPropagation();
            callback();
          }}
        />
      </OverlayTrigger>
    </div>
  );
};

export const DeprecatedWorkspaceVariableAlert = ({ text }) => {
  return (
    <Alert
      svg="tj-info-warning"
      cls="codehinter workspace-variables-alert-banner p-1 mb-0 mt-2"
      data-cy={``}
      imgHeight={18}
      imgWidth={18}
    >
      <div className="d-flex align-items-center">
        <div>{text}</div>
      </div>
    </Alert>
  );
};
