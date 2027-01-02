import CodeHinter from '@/AppBuilder/CodeEditor';
import { ButtonSolid } from '@/_ui/AppButton/AppButton';
import Trash from '@/_ui/Icon/solidIcons/Trash';
import React from 'react';
import { Col, Container, Row } from 'react-bootstrap';
import DropDownSelect from './DropDownSelect';
import { isSqlModeDisabled } from '@/TooljetDatabase/constants';

const RenderColumnUI = ({
  column,
  displayColumns,
  handleColumnChange,
  darkMode,
  value,
  handleValueChange,
  removeColumnOptionsPair,
  id,
  currentColumnType = '',
}) => {
  column = typeof column === 'object' && column !== null ? column : { label: column, value: column };
  const isJSonTypeColumn = currentColumnType === 'jsonb';
  return (
    <div className="" key={id}>
      <Container fluid className="p-0">
        <Row className="mx-0 tooljetdb-condition-row">
          <Col sm="4" className="p-0">
            <DropDownSelect
              useMenuPortal={true}
              showPlaceHolder
              placeholder="Select column"
              value={column}
              options={displayColumns}
              onChange={handleColumnChange}
              darkMode={darkMode}
              buttonClasses="border border-end-0 rounded-start overflow-hidden"
              dataCy="select-column-dropdown"
            />
          </Col>
          <Col sm="8" className="p-0 d-flex tjdb-codhinter-wrapper">
            <CodeHinter
              type="basic"
              initialValue={value ? (typeof value === 'string' ? value : JSON.stringify(value)) : value}
              className="codehinter-plugins"
              placeholder="key"
              onChange={(newValue) => {
                if (isJSonTypeColumn) {
                  handleValueChange(newValue);
                } else {
                  handleValueChange(newValue);
                }
              }}
              {...(isJSonTypeColumn && { lang: 'javascript' })}
              cyLabel="column-value"
            />
            <ButtonSolid
              size="sm"
              variant="ghostBlack"
              className="px-1 rounded-0 border rounded-end qm-delete-btn"
              onClick={() => removeColumnOptionsPair(id)}
              data-cy="tooljetdb-column-delete-button"
            >
              <Trash fill="var(--slate9)" style={{ height: '16px' }} />
            </ButtonSolid>
          </Col>
        </Row>
        {isJSonTypeColumn && !isSqlModeDisabled() && <span>Use SQL mode to update values in nested JSON field </span>}
      </Container>
    </div>
  );
};
export default RenderColumnUI;
