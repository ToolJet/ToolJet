import React from 'react';
import cx from 'classnames';
import OverlayTrigger from 'react-bootstrap/OverlayTrigger';
import Popover from 'react-bootstrap/Popover';
import EditIcon from '../../Icons/EditColumn.svg';
// import CloneIcon from './Icons/Clone.svg';
import DeleteIcon from './Icons/Delete.svg';
import SolidIcon from '@/_ui/Icon/SolidIcons';
import Menu from '../../Icons/Menu.svg';
import { ToolTip } from '@/_components/ToolTip';
import { SCHEMA_ENV_TOOLTIP } from '../../constants';
import { DISABLED_TABLE_ACTION } from '../../tableActionState';

export const ListItemPopover = ({
  onEdit,
  onDelete,
  darkMode,
  handleExportTable,
  onExportCsv,
  onMenuToggle,
  onAddNewColumnBtnClick,
  editTableAction = DISABLED_TABLE_ACTION,
  deleteTableAction = DISABLED_TABLE_ACTION,
}) => {
  const closeMenu = () => {
    document.body.click();
  };

  // Only an environment block gets the tooltip; a permission block stays greyed without one.
  const actionRow = (action, content, className = '') => (
    <ToolTip message={SCHEMA_ENV_TOOLTIP} placement="top" show={action.blockedByEnvironment}>
      <div>
        <div
          className={cx('row', className, action.enabled ? 'cursor-pointer' : 'tj-disabled-row')}
          style={action.enabled ? {} : { opacity: 0.5 }}
        >
          {content}
        </div>
      </div>
    </ToolTip>
  );
  const itemClass = (action) => cx('col text-truncate', { 'tj-text-muted': !action.enabled });

  const popover = (
    <Popover id="popover-contained" className={`table-list-items ${darkMode && 'dark-theme'}`}>
      <Popover.Body className={`${darkMode && 'dark-theme'}`}>
        {actionRow(
          editTableAction,
          <>
            <div className="col-auto" data-cy="edit-option-icon">
              <EditIcon />
            </div>
            <div
              className={itemClass(editTableAction)}
              data-cy="rename-table-option"
              onClick={(event) => {
                event.stopPropagation();
                if (!editTableAction.enabled) return;
                closeMenu();
                onEdit();
              }}
            >
              Edit table
            </div>
          </>
        )}
        {actionRow(
          editTableAction,
          <>
            <div className="col-auto" data-cy="add-new-column-icon">
              <SolidIcon name="column" width="14" />
            </div>
            <div
              className={itemClass(editTableAction)}
              data-cy="add-new-column-option"
              onClick={(event) => {
                event.stopPropagation();
                if (!editTableAction.enabled) return;
                closeMenu();
                onAddNewColumnBtnClick();
              }}
            >
              Add new column
            </div>
          </>,
          'mt-3'
        )}
        <div className="row mt-3 cursor-pointer">
          <div className="col-auto" data-cy="export-schema-option-icon">
            <SolidIcon name="filedownload" width="14" viewBox="0 0 25 25" />
          </div>
          <div
            className="col text-truncate"
            data-cy="export-schema-option"
            onClick={() => {
              closeMenu();
              handleExportTable();
            }}
          >
            Export schema
          </div>
        </div>
        <div className="row mt-3 cursor-pointer">
          <div className="col-auto" data-cy="export-csv-option-icon">
            <SolidIcon name="filedownload" width="14" viewBox="0 0 25 25" />
          </div>
          <div
            className="col text-truncate"
            data-cy="export-csv-option"
            onClick={() => {
              closeMenu();
              onExportCsv();
            }}
          >
            Export data as CSV
          </div>
        </div>
        {/* <div className="row mt-3">
          <div className="col-auto">
            <CloneIcon />
          </div>
          <div className="col text-truncate">Duplicate</div>
        </div> */}
        {actionRow(
          deleteTableAction,
          <>
            <div className="col-auto" data-cy="delete-table-option-icon">
              <DeleteIcon />
            </div>
            <div
              className={itemClass(deleteTableAction)}
              data-cy="delete-table-option"
              onClick={() => {
                if (!deleteTableAction.enabled) return;
                closeMenu();
                onDelete();
              }}
            >
              Delete table
            </div>
          </>,
          'mt-3'
        )}
      </Popover.Body>
    </Popover>
  );

  return (
    <OverlayTrigger trigger="click" placement="bottom" flip rootClose onToggle={onMenuToggle} overlay={popover}>
      <div className={cx(`float-right cursor-pointer table-list-item-popover`)} data-cy="table-kebab-icon">
        <Menu width="20" height="20" />
      </div>
    </OverlayTrigger>
  );
};
