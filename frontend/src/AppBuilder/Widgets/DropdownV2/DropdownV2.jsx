import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import Select, { components } from 'react-select';
import { IconX } from '@tabler/icons-react';

import TriangleDownArrow from '@/_ui/Icon/bulkIcons/TriangleDownArrow';
import TriangleUpArrow from '@/_ui/Icon/bulkIcons/TriangleUpArrow';
import { useEditorStore } from '@/_stores/editorStore';
import Loader from '@/ToolJetUI/Loader/Loader';
import { has, isObject, pick } from 'lodash';
const tinycolor = require('tinycolor2');
import './dropdownV2.scss';
import CustomValueContainer from './CustomValueContainer';
import CustomMenuList from './CustomMenuList';
import CustomOption from './CustomOption';
import Label from '@/_ui/Label';
import cx from 'classnames';
import { getInputBackgroundColor, getInputBorderColor, getInputFocusedColor, sortArray } from './utils';
import { useMenuWidth } from './useMenuWidth';
import { getModifiedColor, getSafeRenderableValue } from '@/AppBuilder/Widgets/utils';
import { isMobileDevice } from '@/_helpers/appUtils';
import {
  getLabelFontSize,
  getLabelWidthOfInput,
  getWidthTypeOfComponentStyles,
} from '@/AppBuilder/Widgets/BaseComponents/hooks/useInput';
import { useShowValidationOnFormSubmit, useFormClear } from '@/AppBuilder/Widgets/Form/FormSignalContext';

const { DropdownIndicator, ClearIndicator } = components;
const INDICATOR_CONTAINER_WIDTH = 60;
const ICON_WIDTH = 18; // includes flex gap 2px

export const CustomDropdownIndicator = (props) => {
  const {
    selectProps: { menuIsOpen },
  } = props;

  return (
    <DropdownIndicator {...props} className={cx({ 'pointer-events-none': isMobileDevice() })}>
      {menuIsOpen ? (
        <TriangleUpArrow width={'18'} className="cursor-pointer" fill={'var(--borders-strong)'} />
      ) : (
        <TriangleDownArrow width={'18'} className="cursor-pointer" fill={'var(--borders-strong)'} />
      )}
    </DropdownIndicator>
  );
};

export const CustomClearIndicator = (props) => {
  const { ['aria-hidden']: _ariaHidden, className, ...innerProps } = props.innerProps;
  return (
    <ClearIndicator
      {...props}
      innerProps={{
        ...innerProps,
        className: [className, 'clear-indicator'].filter(Boolean).join(' '),
        role: 'button',
        'aria-label': 'Clear selection',
      }}
    >
      <IconX size={16} color="var(--borders-strong)" className="cursor-pointer" />
    </ClearIndicator>
  );
};

export const DropdownV2 = ({
  height,
  validate,
  properties,
  styles,
  setExposedVariable,
  setExposedVariables,
  fireEvent,
  darkMode,
  onComponentClick,
  id,
  componentName,
  validation,
  dataCy,
  currentMode,
}) => {
  const {
    label,
    advanced,
    schema,
    placeholder,
    loadingState: dropdownLoadingState,
    disabledState,
    readOnlyState,
    optionsLoadingState,
    sort,
    showClearBtn,
    showSearchInput,
    serverSideSearch,
  } = properties;
  const {
    selectedTextColor,
    fieldBorderRadius,
    justifyContent,
    boxShadow,
    labelColor,
    alignment,
    direction,
    fieldBorderColor,
    fieldBackgroundColor,
    placeholderTextColor,
    labelWidth,
    icon,
    iconVisibility,
    errTextColor,
    auto: labelAutoWidth,
    iconColor,
    accentColor,
    padding,
    widthType,
    menuWidthMode,
    menuCustomWidth,
    labelFontSize,
  } = styles;
  const isInitialRender = useRef(true);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const isMandatory = validation?.mandatory ?? false;
  const options = properties?.options;
  const [currentValue, setCurrentValue] = useState(() => findDefaultItem(advanced ? schema : options));
  const [validationStatus, setValidationStatus] = useState(validate(currentValue));
  // Read-only blocks the USER only: the field keeps its normal look and stays focusable, and values the app writes
  // (selectOption, clear, Default value, Form reset) still land. Disable and Loading win over it on screen.
  const [isDropdownReadOnly, setIsDropdownReadOnly] = useState(!!readOnlyState);
  const readOnlyRef = useRef(isDropdownReadOnly);
  readOnlyRef.current = isDropdownReadOnly;
  // A read-only Dropdown is never judged: the user could not fix what it reports.
  const { isValid, validationError } = isDropdownReadOnly ? { isValid: true, validationError: '' } : validationStatus;
  const toExposedIsValid = (status) => (readOnlyRef.current ? true : status?.isValid);
  const ref = React.useRef(null);
  const dropdownRef = React.useRef(null);
  const selectRef = React.useRef(null);
  const [visibility, setVisibility] = useState(properties.visibility);
  const [isDropdownLoading, setIsDropdownLoading] = useState(dropdownLoadingState);
  const [isDropdownDisabled, setIsDropdownDisabled] = useState(disabledState);
  const isReadOnly = isDropdownReadOnly && !isDropdownDisabled && !isDropdownLoading;
  const [searchInputValue, setSearchInputValue] = useState('');
  const [userInteracted, setUserInteracted] = useState(false);
  useShowValidationOnFormSubmit(setUserInteracted);
  const menuBackgroundColor = getInputBackgroundColor({
    fieldBackgroundColor,
    darkMode,
    isLoading: isDropdownLoading,
    isDisabled: isDropdownDisabled,
  });

  const _height = padding === 'default' ? `${height}px` : `${height + 4}px`;
  const labelRef = useRef();
  function findDefaultItem(schema) {
    let _schema = schema;
    if (!Array.isArray(schema)) {
      _schema = [];
    }
    const defaultItem = _schema?.find((item) => item?.visible === true && item?.default === true);
    return defaultItem?.value;
  }

  const selectOptions = useMemo(() => {
    let _options = advanced ? schema : options;
    if (Array.isArray(_options)) {
      let _selectOptions = _options
        .filter((data) => data?.visible ?? true)
        .map((data) => ({
          ...data,
          label: getSafeRenderableValue(data?.label),
          value: data?.value,
          caption: data?.caption ?? null,
          isDisabled: data?.disable ?? false,
        }));

      return sortArray(_selectOptions, sort);
    } else {
      return [];
    }
  }, [advanced, schema, options, sort]);

  function selectOption(value) {
    const val = selectOptions.filter((option) => !option.isDisabled)?.find((option) => option.value === value);
    if (val) {
      setInputValue(value);
      fireEvent('onSelect');
    }
  }

  const onSearchTextChange = (searchText, actionProps) => {
    if (actionProps.action === 'input-change') {
      setSearchInputValue(searchText);
      setExposedVariable('searchText', searchText);
      fireEvent('onSearchTextChanged');
    }
  };

  const setInputValue = (value) => {
    setCurrentValue(value);
    const _selectedOption = selectOptions.find((option) => option.value === value);
    setExposedVariables({
      value,
      selectedOption: _selectedOption
        ? { ...pick(_selectedOption, ['label', 'value']), caption: _selectedOption?.caption ?? null }
        : null,
    });
    const validationStatus = validate(value);
    setValidationStatus(validationStatus);
    setExposedVariable('isValid', toExposedIsValid(validationStatus));
  };

  const handleClickInsideSelect = () => {
    if (isDropdownDisabled || isDropdownLoading || isDropdownReadOnly) return;
    if (isMenuOpen) {
      setIsMenuOpen(false);
      fireEvent('onBlur');
      setSearchInputValue('');
    } else {
      setIsMenuOpen(true);
      fireEvent('onFocus');
      if (!showSearchInput) {
        selectRef.current.focus();
      }
    }
  };

  const handleClickOutsideSelect = (event) => {
    const menu = document.querySelector(`._tooljet-${componentName}`);
    // The open menu is portalled to the body, outside the widget; a press in it is not outside.
    const menuList = document.getElementById(`dropdown-multiselect-widget-custom-menu-list-${id}`);
    if (
      isMenuOpen &&
      menu &&
      dropdownRef.current &&
      !dropdownRef.current.contains(event.target) &&
      !menu.contains(event.target) &&
      !menuList?.contains(event.target)
    ) {
      setIsMenuOpen(false);
      fireEvent('onBlur');
      setSearchInputValue('');
    }
  };

  // Capture phase, as MultiselectV2 and TagsInput listen: a press another widget stops on its way up (a pack widget's
  // text field, stopped at its host so the canvas drag leaves it alone) still closes the menu.
  useEffect(() => {
    document.addEventListener('mousedown', handleClickOutsideSelect, { capture: true });
    return () => {
      document.removeEventListener('mousedown', handleClickOutsideSelect, { capture: true });
    };
  }, [isMenuOpen, componentName, id]);

  useEffect(() => {
    setInputValue(findDefaultItem(advanced ? schema : options));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [advanced, JSON.stringify(schema), JSON.stringify(options)]);

  useEffect(() => {
    if (visibility !== properties.visibility) setVisibility(properties.visibility);
    if (isDropdownLoading !== dropdownLoadingState) setIsDropdownLoading(dropdownLoadingState);
    if (isDropdownDisabled !== disabledState) setIsDropdownDisabled(disabledState);

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [properties.visibility, dropdownLoadingState, disabledState]);

  useEffect(() => {
    if (isDropdownReadOnly !== !!readOnlyState) setIsDropdownReadOnly(!!readOnlyState);
    if (isInitialRender.current) return;
    setExposedVariable('isReadOnly', !!readOnlyState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnlyState]);

  useEffect(() => {
    if (isInitialRender.current) return;
    // Locking an open menu closes it the way every other close path does, so onFocus/onBlur stay paired.
    if (isDropdownReadOnly && isMenuOpen) {
      setIsMenuOpen(false);
      fireEvent('onBlur');
      setSearchInputValue('');
    }
    setExposedVariable('isValid', isDropdownReadOnly ? true : validationStatus?.isValid);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDropdownReadOnly]);

  // Exposed variables

  useEffect(() => {
    if (isInitialRender.current) return;
    const _options = selectOptions?.map(({ label, value, caption }) => ({ label, value, caption: caption ?? null }));
    setExposedVariable('options', _options);

    setExposedVariable('selectOption', async function (value) {
      let _value = value;
      if (isObject(value) && has(value, 'value')) _value = value?.value;
      selectOption(_value);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentValue, JSON.stringify(selectOptions)]);

  useEffect(() => {
    if (isInitialRender.current) return;
    setExposedVariable('label', label);
  }, [label]);

  useEffect(() => {
    if (isInitialRender.current) return;
    setExposedVariable('searchText', searchInputValue);
  }, [searchInputValue]);

  useEffect(() => {
    if (isInitialRender.current) return;
    setExposedVariable('isVisible', properties.visibility);
  }, [properties.visibility]);

  useEffect(() => {
    if (isInitialRender.current) return;
    setExposedVariable('isLoading', dropdownLoadingState);
  }, [dropdownLoadingState]);

  useEffect(() => {
    if (isInitialRender.current) return;
    setExposedVariable('isDisabled', disabledState);
  }, [disabledState]);

  useEffect(() => {
    if (isInitialRender.current) return;
    setExposedVariable('isMandatory', isMandatory);
  }, [isMandatory]);

  useEffect(() => {
    if (isInitialRender.current) return;
    setExposedVariable('value', currentValue);
  }, [currentValue]);

  useEffect(() => {
    if (isInitialRender.current) return;
    const validationStatus = validate(currentValue);
    setValidationStatus(validationStatus);
    setExposedVariable('isValid', toExposedIsValid(validationStatus));
  }, [validate, currentValue, setExposedVariable]);

  useEffect(() => {
    const _options = selectOptions?.map(({ label, value, caption }) => ({ label, value, caption: caption ?? null }));
    const exposedVariables = {
      clear: async function () {
        setInputValue(null);
      },
      setVisibility: async function (value) {
        setVisibility(!!value);
        setExposedVariable('isVisible', !!value);
      },
      setLoading: async function (value) {
        setIsDropdownLoading(!!value);
        setExposedVariable('isLoading', !!value);
      },
      setDisable: async function (value) {
        setIsDropdownDisabled(!!value);
        setExposedVariable('isDisabled', !!value);
      },
      setReadOnly: async function (value) {
        setIsDropdownReadOnly(!!value);
        setExposedVariable('isReadOnly', !!value);
      },
      selectOption: async function (value) {
        let _value = value;
        if (isObject(value) && has(value, 'value')) _value = value?.value;
        selectOption(_value);
      },
      options: _options,
      value: currentValue,
      label: label,
      searchText: searchInputValue,
      isValid: isValid,
      isVisible: properties.visibility,
      isLoading: dropdownLoadingState,
      isDisabled: disabledState,
      isReadOnly: isDropdownReadOnly,
      isMandatory: isMandatory,
    };
    setExposedVariables(exposedVariables);
    isInitialRender.current = false;
  }, []);

  useFormClear(() => setInputValue(null));

  const [measuredTriggerWidth, setMeasuredTriggerWidth] = useState(0);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      setMeasuredTriggerWidth(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const triggerWidth = measuredTriggerWidth || ref?.current?.getBoundingClientRect?.()?.width;

  const menuContentWidth = useMemo(() => {
    if (menuWidthMode !== 'matchContent') return null;
    if (!Array.isArray(selectOptions) || selectOptions.length === 0) return null;

    try {
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      if (!context) return null;

      const baseFont = window?.getComputedStyle?.(ref?.current || document.body)?.font || '14px Inter, sans-serif';
      context.font = baseFont;

      const maxLabelWidth = selectOptions.reduce((acc, option) => {
        const labelText = `${option?.label ?? ''}`;
        return Math.max(acc, context.measureText(labelText).width || 0);
      }, 0);

      const paddingAllowance = 44; // matches option horizontal padding/spacing
      const measurementBuffer = 24; // buffer so canvas measureText vs actual render don't cause ellipsis
      const computed = Math.ceil(maxLabelWidth + paddingAllowance + measurementBuffer);
      const capped = Math.min(computed, 520);
      return Number.isFinite(capped) ? `${capped}px` : null;
    } catch (_e) {
      return null;
    }
  }, [menuWidthMode, selectOptions, ref]);

  const menuWidthStyle = useMenuWidth(menuWidthMode, menuCustomWidth, triggerWidth, menuContentWidth);

  const customStyles = {
    container: (base) => ({
      ...base,
      width: '100%',
      minWidth: '72px',
    }),
    control: (provided, state) => {
      return {
        ...provided,
        minHeight: _height,
        height: _height,
        boxShadow: state.isFocused ? boxShadow : boxShadow,
        borderRadius: Number.parseFloat(fieldBorderRadius),
        borderColor: getInputBorderColor({
          isFocused: !isReadOnly && (state.isFocused || state.menuIsOpen),
          isValid,
          fieldBorderColor,
          accentColor,
          isLoading: isDropdownLoading,
          isDisabled: isDropdownDisabled,
          userInteracted,
        }),
        backgroundColor: getInputBackgroundColor({
          fieldBackgroundColor,
          darkMode,
          isLoading: isDropdownLoading,
          isDisabled: isDropdownDisabled,
        }),
        '&:hover': {
          borderColor: isReadOnly
            ? getInputBorderColor({ isFocused: false, isValid, fieldBorderColor, accentColor, userInteracted })
            : state.isFocused || state.menuIsOpen
              ? getInputBorderColor({
                  isFocused: true,
                  isValid,
                  fieldBorderColor,
                  accentColor,
                  isLoading: isDropdownLoading,
                  isDisabled: isDropdownDisabled,
                  userInteracted,
                })
              : getModifiedColor(fieldBorderColor, 24),
        },
      };
    },
    valueContainer: (provided, _state) => ({
      ...provided,
      height: _height,
      padding: '0 10px',
      justifyContent,
      display: 'flex',
      gap: '0.13rem',
    }),

    singleValue: (provided, _state) => ({
      ...provided,
      color:
        selectedTextColor !== '#1B1F24'
          ? selectedTextColor
          : isDropdownDisabled || isDropdownLoading
            ? 'var(--text-disabled)'
            : 'var(--text-primary)',
      maxWidth: triggerWidth
        ? triggerWidth - (iconVisibility ? INDICATOR_CONTAINER_WIDTH + ICON_WIDTH : INDICATOR_CONTAINER_WIDTH)
        : undefined,
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
    }),
    input: (provided, _state) => ({
      ...provided,
      color: darkMode ? 'white' : 'black',
      margin: '0px',
    }),
    indicatorSeparator: (_state) => ({
      display: 'none',
    }),
    placeholder: (provided, _state) => ({
      ...provided,
      color: placeholderTextColor || 'var(--cc-placeholder-text)',
    }),
    indicatorsContainer: (provided, _state) => ({
      ...provided,
      height: _height,
      marginRight: '10px',
    }),
    clearIndicator: (provided, _state) => ({
      ...provided,
      padding: '2px',
      '&:hover': {
        padding: '2px',
        backgroundColor: 'var(--interactive-overlays-fill-hover)',
        borderRadius: '6px',
      },
    }),
    dropdownIndicator: (provided, _state) => ({
      ...provided,
      padding: '0px',
    }),
    option: (provided, _state) => ({
      ...provided,
      backgroundColor: _state.isFocused
        ? 'var(--interactive-overlays-fill-hover)'
        : menuBackgroundColor || 'var(--cc-surface1-surface)',
      color: selectedTextColor !== '#1B1F24' ? selectedTextColor : 'var(--cc-primary-text)',
      borderRadius: _state.isFocused && '8px',
      padding: '8px 6px 8px 38px',
      opacity: _state.isDisabled ? 0.3 : 1,
      '&:hover': {
        backgroundColor: _state.isDisabled
          ? menuBackgroundColor || 'var(--cc-surface1-surface)'
          : 'var(--interactive-overlays-fill-hover)',
        borderRadius: '8px',
      },
      display: 'flex',
      cursor: 'pointer',
    }),
    menuList: (provided) => ({
      ...provided,
      ...menuWidthStyle,
      padding: '0 8px',
      borderRadius: '8px',
      // this is needed otherwise :active state doesn't look nice, gap is required
      display: 'flex',
      flexDirection: 'column',
      gap: '4px !important',
      overflowY: 'auto',
      backgroundColor: menuBackgroundColor || 'var(--cc-surface1-surface)',
    }),
    menu: (provided) => ({
      ...provided,
      backgroundColor: menuBackgroundColor || 'var(--cc-surface1-surface)',
      ...menuWidthStyle,
      borderRadius: '8px',
      boxShadow: 'unset',
      marginTop: '5px',
    }),
    menuPortal: (base) => ({
      ...base,
      ...(menuWidthStyle?.maxWidth ? { maxWidth: menuWidthStyle.maxWidth } : {}),
      zIndex: 1040,
    }),
  };
  const _width = getLabelWidthOfInput(widthType, labelWidth); // Max width which label can go is 70% for better UX calculate width based on this value
  const labelFontSizeValue = getLabelFontSize(labelFontSize);
  return (
    <>
      <div
        ref={dropdownRef}
        className={cx('dropdown-widget', 'd-flex', {
          [alignment === 'top' &&
          ((labelWidth != 0 && label?.length != 0) ||
            (labelAutoWidth && labelWidth == 0 && label && label?.length != 0))
            ? 'flex-column'
            : 'align-items-center']: true,
          'flex-row-reverse': direction === 'right' && alignment === 'side',
          'text-right': direction === 'right' && alignment === 'top',
          invisible: !visibility,
          visibility: visibility,
        })}
        style={{
          position: 'relative',
          whiteSpace: 'nowrap',
          width: '100%',
        }}
        onMouseDown={(event) => {
          onComponentClick(id);
          // This following line is needed because sometimes after clicking on canvas then also dropdown remains selected
          useEditorStore.getState().actions.setHoveredComponent('');
        }}
      >
        <Label
          dataCy={dataCy}
          label={label}
          width={labelWidth}
          labelRef={labelRef}
          darkMode={darkMode}
          color={labelColor}
          defaultAlignment={alignment}
          direction={direction}
          auto={labelAutoWidth}
          isMandatory={isMandatory}
          _width={_width}
          widthType={widthType}
          id={`${id}-label`}
          fontSize={labelFontSizeValue}
        />
        <div
          data-cy={`${String(dataCy).toLowerCase()}-actionable-section`}
          className={cx('px-0 h-100 dropdownV2-widget', { 'tj-dropdown-readonly': isReadOnly })}
          ref={ref}
          onClick={handleClickInsideSelect}
          onTouchEnd={handleClickInsideSelect}
          style={{
            ...getWidthTypeOfComponentStyles(widthType, labelWidth, labelAutoWidth, alignment),
          }}
        >
          <Select
            ref={selectRef}
            menuId={id}
            menuIsOpen={isMenuOpen}
            isDisabled={isDropdownDisabled}
            value={selectOptions.filter((option) => option.value === currentValue)[0] ?? null}
            onChange={(selectedOption, actionProps) => {
              // Every user change (an option, the clear button, Backspace) lands here; a read-only Dropdown takes none.
              if (readOnlyRef.current) return;
              if (actionProps.action === 'clear') {
                setInputValue(null);
              }
              if (actionProps.action === 'select-option') {
                if (currentValue === selectedOption.value) {
                  setInputValue(null);
                } else setInputValue(selectedOption.value);
              }
              fireEvent('onSelect');
              setSearchInputValue('');
              setIsMenuOpen(false);
              setUserInteracted(true);
            }}
            options={selectOptions}
            filterOption={(option, input) => {
              if (serverSideSearch === true) return true; // server mode: render all options, no client-side filtering
              if (!input) return true;
              const needle = input.toLowerCase();
              const label = String(option?.label ?? '').toLowerCase();
              const caption = String(option?.data?.caption ?? '').toLowerCase();
              return label.includes(needle) || caption.includes(needle);
            }}
            styles={customStyles}
            aria-hidden={!visibility}
            aria-disabled={isDropdownDisabled}
            aria-busy={isDropdownLoading}
            aria-required={isMandatory}
            aria-invalid={!isValid}
            aria-errormessage={userInteracted && !isValid ? `${id}-validation-error` : undefined}
            id={`component-${id}`}
            aria-labelledby={`${id}-label`}
            aria-label={!labelAutoWidth && labelWidth == 0 && label?.length != 0 ? label : undefined}
            isLoading={isDropdownLoading}
            showSearchInput={showSearchInput}
            serverSideSearch={serverSideSearch}
            onInputChange={onSearchTextChange}
            inputValue={searchInputValue}
            placeholder={placeholder}
            menuPortalTarget={document.body}
            classNames={{ menuPortal: () => 'tj-widget-overlay' }}
            menuWidthStyle={menuWidthStyle}
            components={{
              MenuList: CustomMenuList,
              ValueContainer: CustomValueContainer,
              Option: CustomOption,
              LoadingIndicator: () => <Loader style={{ right: '11px', zIndex: 3, position: 'absolute' }} width="16" />,
              DropdownIndicator: isDropdownLoading || isReadOnly ? () => null : CustomDropdownIndicator,
              ClearIndicator: showClearBtn && !isReadOnly ? CustomClearIndicator : () => null,
            }}
            isClearable
            tabSelectsValue={false}
            allowValueTextSelection={isReadOnly && currentMode === 'view'}
            icon={icon}
            doShowIcon={iconVisibility}
            iconColor={iconColor}
            accentColor={accentColor}
            isSearchable={false}
            darkMode={darkMode}
            menuBackgroundColor={menuBackgroundColor}
            optionsLoadingState={optionsLoadingState && advanced}
            placeholderTextColor={placeholderTextColor}
            menuPlacement="auto"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !isMenuOpen && !isDropdownLoading && !isDropdownReadOnly) {
                setIsMenuOpen(true);
                fireEvent('onFocus');
                e.preventDefault();
              }
              if (e.key === 'Escape' && isMenuOpen) {
                setIsMenuOpen(false);
                fireEvent('onBlur');
                e.preventDefault();
              }
            }}
            // This is not setting minheight, required to help calculate menuPlacement by providing fixed height upfront before rendering (required in the case of modal)
            minMenuHeight={300}
          />
        </div>
      </div>
      {userInteracted && visibility && !isValid && (
        <div
          id={`${id}-validation-error`}
          className={'d-flex'}
          style={{
            color: errTextColor,
            justifyContent: direction === 'right' ? 'flex-start' : 'flex-end',
            fontSize: '11px',
            fontWeight: '400',
            lineHeight: '16px',
          }}
        >
          {validationError}
        </div>
      )}
    </>
  );
};
