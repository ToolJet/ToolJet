import { getWorkspaceId } from '@/_helpers/utils';
import { ButtonSolid } from '@/_ui/AppButton/AppButton';
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Select, { components } from 'react-select';
import { FilterPreview } from '@/_components';
import './appSelect.theme.scss';

export const RESOURCE_TYPE = {
  APPS: 'app',
  DATA_SOURCES: 'data_source',
  WORKFLOWS: 'workflow',
  FOLDERS: 'folder',
  TOOLJET_DB_TABLES: 'tooljet_db_table',
};

export const getResourceTypeConfig = (resourceType) => {
  switch (resourceType) {
    case RESOURCE_TYPE.APPS:
      return {
        placeholder: 'Select apps..',
        noOptionsMessage: 'No apps found',
        icon: 'apps',
      };
    case RESOURCE_TYPE.DATA_SOURCES:
      return {
        placeholder: 'Select data sources..',
        noOptionsMessage: 'No data sources found',
        icon: 'datasource',
      };
    case RESOURCE_TYPE.WORKFLOWS:
      return {
        placeholder: 'Select workflows..',
        noOptionsMessage: 'No workflows found',
        icon: 'workflows',
      };
    case RESOURCE_TYPE.FOLDERS:
      return {
        placeholder: 'Select folders..',
        noOptionsMessage: 'There are no folders created yet',
        icon: 'folder',
      };
    case RESOURCE_TYPE.TOOLJET_DB_TABLES:
      return {
        placeholder: 'Select tables..',
        noOptionsMessage: 'No tables found',
        icon: 'table',
      };
    default:
      return {
        placeholder: 'Select resources..',
        noOptionsMessage: 'No resources found',
        icon: 'apps',
      };
  }
};

export function AppsSelect(props) {
  const { customComponents, ...rest } = props;
  const navigate = useNavigate();
  const workspaceId = getWorkspaceId();
  const darkMode = localStorage.getItem('darkMode') === 'true';
  const resourceConfig = getResourceTypeConfig(props.resourceType);

  //Will be used when workspace routing settings have been merged
  const Menu = (props) => {
    return (
      <components.Menu {...props}>
        {props.children}
        <div className="add-group-btn">
          <ButtonSolid
            onClick={() => navigate(`/${workspaceId}/workspace-settings`)}
            iconCustomClass="rectangle-add-icon"
            className="create-group"
            fill="var(--indigo9)"
            variant="secondary"
            leftIcon="addrectangle"
          >
            Create new group
          </ButtonSolid>
        </div>
      </components.Menu>
    );
  };

  const InputOption = ({ getStyles, Icon, isDisabled, isFocused, isSelected, children, innerProps, ...rest }) => {
    const [isActive, setIsActive] = useState(false);
    const onMouseDown = () => setIsActive(true);
    const onMouseUp = () => setIsActive(false);
    const onMouseLeave = () => setIsActive(false);

    const style = {
      alignItems: 'center',
      backgroundColor: 'transparent',
      color: 'inherit',
      display: 'flex ',
    };

    const props = {
      ...innerProps,
      onMouseDown,
      onMouseUp,
      onMouseLeave,
      style,
    };

    return (
      <components.Option
        {...rest}
        isDisabled={isDisabled}
        isFocused={isFocused}
        isSelected={isSelected}
        getStyles={getStyles}
        innerProps={props}
        className={isDisabled && 'disabled'}
      >
        <input
          style={{ width: '1.2rem', height: '1.2rem', borderRadius: '6px !important' }}
          type="checkbox"
          className="form-check-input"
          checked={isSelected}
          data-cy="group-check-input"
        />
        <div className="select-option">{children}</div>
      </components.Option>
    );
  };

  const MultiValue = (props) => {
    // Check if props.data exists and is not "all"
    if (!props.data?.isAllField) {
      return (
        <components.MultiValue {...props}>
          <div className="selected-value">{props.data.name}</div>
        </components.MultiValue>
      );
    }
  };

  const selectStyles = {
    indicatorSeparator: (base) => ({
      ...base,
      display: 'none',
    }),
    multiValue: (base) => ({
      ...base,
      borderRadius: '6px',
      backgroundColor: 'var(--slate3)',
      color: 'var(--slate11)',
      '.selected-value': {
        padding: '0px 6px 1px 3px',
        color: 'var(--slate11)',
      },
    }),
    multiValueRemove: (base, state) => ({
      ...base,
      '&:hover': {
        backgroundColor: 'var(--tomato3)',
        color: 'var(--tomato9)',
      },
      paddingLeft: '0px',
      ...(state.data.isFixed && { display: 'none' }),
    }),
    input: (base) => ({
      ...base,
      input: {
        height: '25px !important',
        color: 'var(--slate11) !important',
      },
    }),
    control: (base) => ({
      ...base,
      outline: 'none',
      border: '1px solid var(--slate7)',
      boxShadow: 'none',
      borderRadius: '6px',
      background: 'unset',
      '&:hover': {
        border: '1px solid var(--slate8)',
      },
    }),
    menuList: (base) => ({
      ...base,
      maxHeight: '200px',
    }),
    menu: (base) => ({
      ...base,
      background: darkMode ? '#1c1f26' : 'var(--slate1)',
      color: darkMode ? '#c1c8cd' : 'inherit',
      '.add-group-btn': {
        display: 'flex',
        justifyContent: 'flex-end',
        padding: '8px',
        borderTop: `1px solid ${darkMode ? '#2c3038' : 'var(--slate5)'}`,
        '.create-group': {
          background: 'none !important',
          '.rectangle-add-icon': {
            width: '20px',
            height: '20px',
          },
        },
      },
    }),
    menuPortal: (base) => ({
      ...base,
      zIndex: 1060,
    }),
    option: (base, state) => ({
      ...base,
      backgroundColor: state.isFocused ? (darkMode ? '#2c3038' : 'var(--slate3)') : 'transparent',
      color: darkMode ? '#c1c8cd' : 'inherit',
      '.select-option': {
        margin: '0px 10px',
      },
    }),
  };

  return (
    <Select
      isDisabled={props.disabled}
      isMulti
      width={'100%'}
      isClearable={false}
      hasSearch={true}
      closeMenuOnSelect={false}
      hideSelectedOptions={false}
      className={darkMode && 'theme-dark dark-theme'}
      {...rest}
      components={{ Option: InputOption, MultiValue, IndicatorSeparator: null, ...(customComponents || {}) }}
      onChange={(selected) => {
        const isCurrentSelectAll = props.value.find((app) => app?.isAllField)?.isAllField;
        const isSelectAllPresentInSelection = selected.find((app) => app?.isAllField)?.isAllField;
        if (
          props.allowSelectAll &&
          selected !== null &&
          selected.length > 0 &&
          isSelectAllPresentInSelection &&
          !isCurrentSelectAll
        ) {
          if (props.value.find((app) => app?.isAllField)?.isAllField)
            props.onChange(selected.filter((app) => !app?.isAllField));
          return props.onChange([...props.options, props.allOption]);
        }
        if (isCurrentSelectAll && !isSelectAllPresentInSelection) return props.onChange([]);
        return props.onChange(selected.filter((app) => !app?.isAllField));
      }}
      options={[props.allowSelectAll && props.options?.length > 0 ? props.allOption : null, ...props.options].filter(
        Boolean
      )}
      styles={selectStyles}
      menuPortalTarget={document.body}
      menuPosition="fixed"
      placeholder={resourceConfig.placeholder}
      noOptionsMessage={() => resourceConfig.noOptionsMessage}
    />
    // </div>
  );
}

AppsSelect.defaultProps = {
  allOption: {
    label: 'Select all',
    value: '*',
    isAllField: true,
  },
  resourceType: RESOURCE_TYPE.APPS,
};
