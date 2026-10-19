import React from 'react';
import { resolveReferences } from '@/_helpers/utils';
import { useTranslation } from 'react-i18next';
import CodeHinter from '@/AppBuilder/CodeEditor';
import { EventManager } from '../../../EventManager';
import { ProgramaticallyHandleProperties } from '../ProgramaticallyHandleProperties';
import { OptionsList } from '../SelectOptionsList/OptionsList';
import { ValidationProperties } from './ValidationProperties';
import DatepickerProperties from './DatepickerProperties';
import DeprecatedColumnTypeMsg, {
  DeprecatedColumnTooltip,
  checkIfTableColumnDeprecated,
} from './DeprecatedColumnTypeMsg';
import CustomSelect from '@/_ui/Select';
import defaultStyles from '@/_ui/Select/styles';
import SolidIcon from '@/_ui/Icon/SolidIcons';
import { getColumnIcon } from '../utils';
import { components } from 'react-select';
import Check from '@/_ui/Icon/solidIcons/Check';
import Icon from '@/_ui/Icon/solidIcons/index';
import RatingIconToggle from './RatingColumn/RatingIconToggle';
import RatingColumnProperties from './RatingColumn/RatingColumnProperties';
import { ButtonListManager } from './ButtonListManager';
import { ButtonPropertiesTab } from './ButtonPropertiesTab';
import ToggleGroup from '@/ToolJetUI/SwitchGroup/ToggleGroup';
import ToggleGroupItem from '@/ToolJetUI/SwitchGroup/ToggleGroupItem';
import { ArrowLeft, Minus, ArrowRight } from 'lucide-react';
import { buttonDisplayOf } from '@/AppBuilder/Widgets/NewTable/_utils/rowActionIcon';
import { supportsCellClickEvent } from '@/AppBuilder/Widgets/NewTable/_utils/tableEventUtils';

export const ColumnTypeOption = (props) => {
  const ColumnIcon = getColumnIcon(props.data.value);
  const isDeprecated = checkIfTableColumnDeprecated(props.data.value);

  return (
    <components.Option {...props}>
      <DeprecatedColumnTooltip columnType={props.data.value}>
        <div className="d-flex justify-content-between align-items-center">
          <div className="d-flex align-items-center gap-2">
            {ColumnIcon && <ColumnIcon width="16" height="16" />}
            <span>{props.label}</span>
          </div>
          <div className="d-flex align-items-center gap-2">
            {props.isSelected && (
              <span>
                <Check width={'20'} fill={'#3E63DD'} />
              </span>
            )}
            {isDeprecated && (
              <span>
                <Icon name={'warning'} height={16} width={16} fill="#DB4324" />
              </span>
            )}
          </div>
        </div>
      </DeprecatedColumnTooltip>
    </components.Option>
  );
};

const CustomValueContainer = ({ data, ...props }) => {
  const Icon = getColumnIcon(data.value);
  return (
    <div className="d-flex align-items-center gap-2">
      {Icon && <Icon width="16" height="16" />}
      <span>{data.label}</span>
    </div>
  );
};

// How a button column draws its buttons in the ToolJet UI 2.0 look: labelled buttons, icon buttons (the label as a
// tooltip), or one "..." menu. The ToolJet look always draws labelled buttons.
const ButtonDisplayControl = ({ value, onChange }) => (
  <div className="d-flex pin-column-control" data-cy="button-column-display">
    <label className="d-flex align-items-center" style={{ flex: '1 1 0' }}>
      Show as
    </label>
    <ToggleGroup defaultValue={buttonDisplayOf(value)} onValueChange={onChange} style={{ width: '58%' }}>
      <ToggleGroupItem value="buttons">Buttons</ToggleGroupItem>
      <ToggleGroupItem value="icons">Icons</ToggleGroupItem>
      <ToggleGroupItem value="menu">Menu</ToggleGroupItem>
    </ToggleGroup>
  </div>
);

const PinColumnControl = ({ value, onChange }) => {
  return (
    <div className="d-flex pin-column-control">
      <label className="d-flex align-items-center" style={{ flex: '1 1 0' }}>
        Freeze column
      </label>
      <ToggleGroup defaultValue={value} onValueChange={onChange} style={{ width: '58%' }}>
        <ToggleGroupItem value="left">
          <ArrowLeft size={14} />
        </ToggleGroupItem>
        <ToggleGroupItem value="unpinned">
          <Minus size={14} />
        </ToggleGroupItem>
        <ToggleGroupItem value="right">
          <ArrowRight size={14} />
        </ToggleGroupItem>
      </ToggleGroup>
    </div>
  );
};

export const PropertiesTabElements = ({
  column,
  index,
  darkMode,
  currentState,
  onColumnItemChange,
  getPopoverFieldSource,
  setColumnPopoverRootCloseBlocker,
  component,
  props,
  columnEventChanged,
  timeZoneOptions,
  handleEventManagerPopoverCallback,
  selectedButtonId,
  setSelectedButtonId,
  buttonManager,
}) => {
  const { t } = useTranslation();
  const { addButton, removeButton, updateButtonProperty, reorderButtons, getButton } = buttonManager;

  const customStylesForSelect = {
    ...defaultStyles(darkMode, '100%'),
  };
  return (
    <>
      {!selectedButtonId && (
        <>
          {column.columnType && <DeprecatedColumnTypeMsg columnType={column.columnType} darkMode={darkMode} />}
          <div className="field px-3" data-cy={`dropdown-column-type`} onClick={(e) => e.stopPropagation()}>
            <label data-cy={`label-column-type`} className="form-label">
              {t('widget.Table.columnType', 'Column type')}
            </label>

            <CustomSelect
              options={[
                { label: 'String', value: 'string' },
                { label: 'Number', value: 'number' },
                { label: 'Text', value: 'text' },
                { label: 'Date Picker', value: 'datepicker' },
                { label: 'Select', value: 'select' },
                { label: 'MultiSelect', value: 'newMultiSelect' },
                { label: 'Tags', value: 'tagsV2' },
                { label: 'Boolean', value: 'boolean' },
                { label: 'Image', value: 'image' },
                { label: 'Link', value: 'link' },
                { label: 'JSON', value: 'json' },
                { label: 'Markdown', value: 'markdown' },
                { label: 'HTML', value: 'html' },
                { label: 'Rating', value: 'rating' },
                { label: 'Button', value: 'button' },
                // Following column types are deprecated
                { label: 'Default', value: 'default' },
                { label: 'Dropdown', value: 'dropdown' },
                { label: 'Multiselect', value: 'multiselect' },
                { label: 'Toggle switch', value: 'toggle' },
                { label: 'Radio', value: 'radio' },
                { label: 'Badge', value: 'badge' },
                { label: 'Multiple badges', value: 'badges' },
                { label: 'Tags', value: 'tags' },
              ]}
              components={{
                DropdownIndicator,
                Option: ColumnTypeOption,
                SingleValue: CustomValueContainer,
              }}
              onChange={(value) => {
                onColumnItemChange(index, 'columnType', value);
              }}
              value={column.columnType}
              useCustomStyles={true}
              styles={customStylesForSelect}
              className={`column-type-table-inspector`}
            />
          </div>
          <div className="field px-3" data-cy={`input-and-label-column-name`}>
            <label data-cy={`label-column-name`} className="form-label">
              {t('widget.Table.columnName', 'Column name')}
            </label>
            <CodeHinter
              currentState={currentState}
              initialValue={column.name}
              theme={darkMode ? 'monokai' : 'default'}
              mode="javascript"
              lineNumbers={false}
              placeholder={column.name}
              onChange={(value) => onColumnItemChange(index, 'name', value)}
              componentName={getPopoverFieldSource(column.columnType, 'name')}
              popOverCallback={(showing) => {
                setColumnPopoverRootCloseBlocker('name', showing);
              }}
            />
          </div>
          <div data-cy={`input-and-label-key`} className="field px-3">
            <label className="form-label">{t('widget.Table.key', 'Key')}</label>
            <CodeHinter
              currentState={currentState}
              initialValue={column.key}
              theme={darkMode ? 'monokai' : 'default'}
              mode="javascript"
              lineNumbers={false}
              placeholder={column.name}
              onChange={(value) => onColumnItemChange(index, 'key', value)}
              componentName={getPopoverFieldSource(column.columnType, 'key')}
              popOverCallback={(showing) => {
                setColumnPopoverRootCloseBlocker('tableKey', showing);
              }}
            />
          </div>
        </>
      )}
      {column.columnType !== 'button' && (
        <div data-cy={`transformation-field`} className="field px-3">
          <label className="form-label">{t('widget.Table.transformationField', 'Transformation')}</label>
          <CodeHinter
            currentState={currentState}
            initialValue={column?.transformation ?? '{{cellValue}}'}
            theme={darkMode ? 'monokai' : 'default'}
            mode="javascript"
            lineNumbers={false}
            placeholder={column.name}
            onChange={(value) => onColumnItemChange(index, 'transformation', value)}
            componentName={getPopoverFieldSource(column.columnType, 'transformation')}
            popOverCallback={(showing) => {
              setColumnPopoverRootCloseBlocker('transformation', showing);
            }}
            enablePreview={false}
          />
        </div>
      )}
      {column.columnType === 'rating' && (
        <div data-cy={`rating-type-field`} className="field px-3 d-flex justify-content-between">
          <label className="form-label d-flex align-items-center">{'Icon'}</label>
          <RatingIconToggle
            value={column.iconType}
            onChange={(value) => onColumnItemChange(index, 'iconType', value)}
          />
        </div>
      )}
      {column.columnType === 'toggle' && (
        <div className="px-3">
          <EventManager
            sourceId={props?.component?.id}
            eventSourceType="table_column"
            customEventRefs={{ ref: column.name }}
            hideEmptyEventsAlert={true}
            eventMetaDefinition={{ events: { onChange: { displayName: 'On change' } } }}
            currentState={currentState}
            dataQueries={props.dataQueries}
            components={props.components}
            eventsChanged={(events) => columnEventChanged(column, events)}
            apps={props.apps}
            popOverCallback={(showing) => {
              handleEventManagerPopoverCallback(showing);
            }}
            pages={props.pages}
          />
        </div>
      )}
      {column.columnType === 'button' && !selectedButtonId && (
        <>
          <div className="border mx-3 column-popover-card-ui" style={{ borderRadius: '6px' }}>
            <div style={{ background: 'var(--surfaces-surface-02)', padding: '8px 12px' }}>
              <ProgramaticallyHandleProperties
                label="Visibility"
                currentState={currentState}
                index={index}
                darkMode={darkMode}
                callbackFunction={onColumnItemChange}
                property="columnVisibility"
                props={column}
                component={component}
                paramMeta={{ type: 'toggle', displayName: 'Visibility' }}
                paramType="properties"
              />
              {component?.component?.definition?.styles?.tableLook?.value === 'shadcn' ? (
                <ButtonDisplayControl
                  value={column.buttonDisplay}
                  onChange={(value) => value && onColumnItemChange(index, 'buttonDisplay', value)}
                />
              ) : null}
            </div>
          </div>
          <ButtonListManager
            buttons={column.buttons || []}
            onAddButton={addButton}
            onReorderButtons={reorderButtons}
            onSelectButton={setSelectedButtonId}
          />
        </>
      )}

      {column.columnType === 'button' && selectedButtonId && (
        <ButtonPropertiesTab
          button={getButton(selectedButtonId)}
          column={column}
          index={index}
          darkMode={darkMode}
          currentState={currentState}
          onButtonPropertyChange={(property, value) => updateButtonProperty(selectedButtonId, property, value)}
          setColumnPopoverRootCloseBlocker={setColumnPopoverRootCloseBlocker}
          component={component}
          props={props}
          columnEventChanged={columnEventChanged}
          handleEventManagerPopoverCallback={handleEventManagerPopoverCallback}
        />
      )}
      {(column.columnType === 'dropdown' ||
        column.columnType === 'multiselect' ||
        column.columnType === 'badge' ||
        column.columnType === 'badges' ||
        column.columnType === 'radio') && (
        <div>
          <div data-cy={`input-and-label-values`} className="field mb-2 px-3">
            <label className="form-label">{t('widget.Table.values', 'Values')}</label>
            <CodeHinter
              currentState={currentState}
              initialValue={column.values}
              theme={darkMode ? 'monokai' : 'default'}
              mode="javascript"
              lineNumbers={false}
              placeholder={'{{[1, 2, 3]}}'}
              onChange={(value) => onColumnItemChange(index, 'values', value)}
              componentName={getPopoverFieldSource(column.columnType, 'values')}
              popOverCallback={(showing) => {
                setColumnPopoverRootCloseBlocker('values', showing);
              }}
            />
          </div>
          <div data-cy={`input-and-label-labels`} className="field mb-2 px-3">
            <label className="form-label">{t('widget.Table.labels', 'Labels')}</label>
            <CodeHinter
              currentState={currentState}
              initialValue={column.labels}
              theme={darkMode ? 'monokai' : 'default'}
              mode="javascript"
              lineNumbers={false}
              placeholder={'{{["one", "two", "three"]}}'}
              onChange={(value) => onColumnItemChange(index, 'labels', value)}
              componentName={getPopoverFieldSource(column.columnType, 'labels')}
              popOverCallback={(showing) => {
                setColumnPopoverRootCloseBlocker('labels', showing);
              }}
            />
          </div>
        </div>
      )}
      {column.columnType === 'link' && (
        <>
          <div className="field mb-2 px-3">
            <label className="form-label">Display text</label>
            <CodeHinter
              currentState={currentState}
              initialValue={column?.displayText}
              theme={darkMode ? 'monokai' : 'default'}
              mode="javascript"
              lineNumbers={false}
              placeholder={'Display text'}
              onChange={(value) => onColumnItemChange(index, 'displayText', value)}
              componentName={getPopoverFieldSource(column.columnType, 'displayText')}
            />
          </div>

          <div className="border  mx-3" style={{ borderRadius: '6px', overflow: 'hidden' }}>
            <div style={{ background: 'var(--surfaces-surface-02)', padding: '8px 12px' }}>
              <ProgramaticallyHandleProperties
                label="Link target"
                currentState={currentState}
                index={index}
                darkMode={darkMode}
                callbackFunction={onColumnItemChange}
                property="linkTarget"
                props={column}
                component={component}
                paramMeta={{
                  type: 'toggle',
                  displayName: 'Open in new tab',
                }}
                paramType="properties"
              />
            </div>
          </div>
        </>
      )}
      {column.columnType === 'image' && (
        <div data-cy={`input-and-label-alt-text`} className="field mb-2 px-3">
          <label className="form-label">{t('widget.Table.altText', 'Alt text')}</label>
          <CodeHinter
            currentState={currentState}
            initialValue={column?.altText}
            theme={darkMode ? 'monokai' : 'default'}
            mode="javascript"
            lineNumbers={false}
            placeholder={'Image description'}
            onChange={(value) => onColumnItemChange(index, 'altText', value)}
            componentName={getPopoverFieldSource(column.columnType, 'altText')}
            popOverCallback={(showing) => {
              setColumnPopoverRootCloseBlocker('altText', showing);
            }}
          />
        </div>
      )}
      {column.columnType === 'number' && (
        <div className="field mb-2 px-3">
          <label className="form-label">{t('widget.Table.decimalPlaces', 'Decimal Places')}</label>
          <CodeHinter
            currentState={currentState}
            initialValue={column?.decimalPlaces}
            theme={darkMode ? 'monokai' : 'default'}
            mode="javascript"
            lineNumbers={false}
            placeholder={'{{2}}'}
            onChange={(value) => onColumnItemChange(index, 'decimalPlaces', value)}
            componentName={getPopoverFieldSource(column.columnType, 'decimalPlaces')}
            popOverCallback={(showing) => {
              setColumnPopoverRootCloseBlocker('decimalPlaces', showing);
            }}
          />
        </div>
      )}
      {column.columnType === 'number' &&
        [
          ['prefix', 'Prefix', '$'],
          ['suffix', 'Suffix', '%'],
        ].map(([property, label, placeholder]) => (
          <div className="field mb-2 px-3" key={property}>
            <label className="form-label">{label}</label>
            <CodeHinter
              currentState={currentState}
              initialValue={column?.[property]}
              theme={darkMode ? 'monokai' : 'default'}
              mode="javascript"
              lineNumbers={false}
              placeholder={placeholder}
              onChange={(value) => onColumnItemChange(index, property, value)}
              componentName={getPopoverFieldSource(column.columnType, property)}
              popOverCallback={(showing) => {
                setColumnPopoverRootCloseBlocker(property, showing);
              }}
            />
          </div>
        ))}
      {column.columnType === 'string' && (
        <div className="field mb-2 px-3">
          <ProgramaticallyHandleProperties
            label="Show as status chip"
            currentState={currentState}
            index={index}
            darkMode={darkMode}
            callbackFunction={onColumnItemChange}
            property="displayAsChip"
            props={column}
            component={component}
            paramMeta={{ type: 'toggle', displayName: 'Show as status chip' }}
            paramType="properties"
          />
        </div>
      )}
      {column.columnType === 'string' && (
        <div className="field mb-2 px-3">
          <ProgramaticallyHandleProperties
            label="Show avatar"
            currentState={currentState}
            index={index}
            darkMode={darkMode}
            callbackFunction={onColumnItemChange}
            property="displayAvatar"
            props={column}
            component={component}
            paramMeta={{ type: 'toggle', displayName: 'Show avatar' }}
            paramType="properties"
          />
        </div>
      )}
      {column.columnType === 'number' && (
        <div className="field mb-2 px-3">
          <ProgramaticallyHandleProperties
            label="Thousands separator"
            currentState={currentState}
            index={index}
            darkMode={darkMode}
            callbackFunction={onColumnItemChange}
            property="thousandSeparator"
            props={column}
            component={component}
            paramMeta={{ type: 'toggle', displayName: 'Thousands separator' }}
            paramType="properties"
          />
        </div>
      )}
      {!['image', 'link', 'button'].includes(column.columnType) && (
        <div className="border mx-3 column-popover-card-ui" style={{ borderRadius: '6px' }}>
          <div style={{ background: 'var(--surfaces-surface-02)', padding: '8px 12px' }}>
            <ProgramaticallyHandleProperties
              label="make editable"
              currentState={currentState}
              index={index}
              darkMode={darkMode}
              callbackFunction={onColumnItemChange}
              property="isEditable"
              props={column}
              component={component}
              paramMeta={{ type: 'toggle', displayName: 'Make editable' }}
              paramType="properties"
            />
          </div>
          {(column?.fxActiveFields?.includes('isEditable') || resolveReferences(column?.isEditable)) && (
            <ValidationProperties
              item={column}
              itemType={column?.columnType}
              index={index}
              darkMode={darkMode}
              currentState={currentState}
              onColumnItemChange={onColumnItemChange}
              getPopoverFieldSource={getPopoverFieldSource}
              setColumnPopoverRootCloseBlocker={setColumnPopoverRootCloseBlocker}
            />
          )}
        </div>
      )}
      {/* <div className="border mx-3 tw-rounded-md column-popover-card-ui">
        <div className="tw-bg-background-surface-layer-02 tw-px-3 tw-py-2">
          <ProgramaticallyHandleProperties
            label="disable column sort"
            currentState={currentState}
            index={index}
            darkMode={darkMode}
            callbackFunction={onColumnItemChange}
            property="disableSort"
            props={column}
            component={component}
            paramMeta={{ type: 'toggle', displayName: 'Disable column sort' }}
            paramType="properties"
          />
        </div>
      </div> */}
      {column.columnType === 'json' && (
        <div className="border mx-3 column-popover-card-ui" style={{ borderRadius: '6px', marginTop: '-8px' }}>
          <div style={{ background: 'var(--surfaces-surface-02)', padding: '8px 12px' }}>
            <ProgramaticallyHandleProperties
              label="Indent"
              currentState={currentState}
              index={index}
              darkMode={darkMode}
              callbackFunction={onColumnItemChange}
              property="jsonIndentation"
              props={column}
              component={component}
              paramMeta={{ type: 'toggle', displayName: 'Indent' }}
              paramType="properties"
            />
          </div>
        </div>
      )}
      {column.columnType !== 'button' && (
        <div className="border mx-3 column-popover-card-ui" style={{ borderRadius: '6px', marginTop: '-8px' }}>
          <div style={{ background: 'var(--surfaces-surface-02)', padding: '8px 12px' }}>
            <ProgramaticallyHandleProperties
              label="Visibility"
              currentState={currentState}
              index={index}
              darkMode={darkMode}
              callbackFunction={onColumnItemChange}
              property="columnVisibility"
              props={column}
              component={component}
              paramMeta={{ type: 'toggle', displayName: 'Visibility' }}
              paramType="properties"
            />
          </div>
        </div>
      )}
      <div className="border mx-3 column-popover-card-ui" style={{ borderRadius: '6px', marginTop: '-8px' }}>
        <div style={{ background: 'var(--surfaces-surface-02)', padding: '8px 12px' }}>
          <PinColumnControl
            value={column?.pinPosition ?? 'unpinned'}
            onChange={(value) => value && onColumnItemChange(index, 'pinPosition', value)}
          />
        </div>
      </div>

      {['select', 'newMultiSelect', 'datepicker', 'rating', 'tagsV2'].includes(column.columnType) && (
        <hr className="mx-0 my-2" />
      )}
      {column.columnType === 'datepicker' && (
        <div className="field" style={{ marginTop: '-24px' }}>
          <DatepickerProperties
            column={column}
            index={index}
            darkMode={darkMode}
            currentState={currentState}
            onColumnItemChange={onColumnItemChange}
            component={component}
          />
        </div>
      )}
      {column.columnType === 'rating' && (
        <RatingColumnProperties
          column={column}
          index={index}
          darkMode={darkMode}
          currentState={currentState}
          onColumnItemChange={onColumnItemChange}
          getPopoverFieldSource={getPopoverFieldSource}
          setColumnPopoverRootCloseBlocker={setColumnPopoverRootCloseBlocker}
          component={component}
        />
      )}
      {['select', 'newMultiSelect', 'tagsV2'].includes(column.columnType) && (
        <OptionsList
          column={column}
          props={props}
          index={index}
          darkMode={darkMode}
          currentState={currentState}
          getPopoverFieldSource={getPopoverFieldSource}
          setColumnPopoverRootCloseBlocker={setColumnPopoverRootCloseBlocker}
          paramToUpdate={'columns'}
          component={component}
          onColumnItemChange={onColumnItemChange}
        />
      )}
      {supportsCellClickEvent(column) && !selectedButtonId && (
        <div className="px-3" data-cy="column-cell-events">
          <EventManager
            sourceId={props?.component?.id}
            eventSourceType="table_column"
            customEventRefs={{ ref: column.id }}
            hideEmptyEventsAlert={true}
            eventMetaDefinition={{ events: { onCellClicked: { displayName: 'Cell clicked' } } }}
            currentState={currentState}
            dataQueries={props.dataQueries}
            components={props.components}
            eventsChanged={(events) => columnEventChanged(column, events)}
            apps={props.apps}
            popOverCallback={(showing) => {
              handleEventManagerPopoverCallback(showing);
            }}
            pages={props.pages}
          />
        </div>
      )}
    </>
  );
};
const DropdownIndicator = (props) => {
  return (
    <div {...props}>
      {/* Your custom SVG */}
      {props.selectProps.menuIsOpen ? (
        <SolidIcon name="arrowUpTriangle" width="16" height="16" fill={'#6A727C'} />
      ) : (
        <SolidIcon name="arrowDownTriangle" width="16" height="16" fill={'#6A727C'} />
      )}
    </div>
  );
};
