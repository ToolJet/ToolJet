import React, { useState, useEffect, useRef } from 'react';
import { determineJustifyContentValue } from '@/_helpers/utils';
import OverlayTrigger from 'react-bootstrap/OverlayTrigger';
import SolidIcon from '@/_ui/Icon/SolidIcons';
import { noop } from 'lodash';
import useStore from '@/AppBuilder/_stores/store';
import { ValidationErrorTooltip } from '../ValidationErrorTooltip';

/**
 * Utility function to generate input step for decimal places
 */
const getInputStep = (allowedDecimalPlaces) => {
  if (allowedDecimalPlaces === null || allowedDecimalPlaces === undefined) {
    return 'any';
  }

  const num = Number(allowedDecimalPlaces);
  if (!Number.isFinite(num) || num < 0) {
    return 'any';
  }

  const validDecimalPlaces = Math.floor(num);
  return validDecimalPlaces === 0 ? '1' : `0.${'0'.repeat(validDecimalPlaces - 1)}1`;
};

/**
 * Utility function to remove excess decimal places
 */
const removingExcessDecimalPlaces = (value, allowedDecimalPlaces) => {
  if (value?.toString()?.includes('.')) {
    const [integerPart, decimalPart] = value.toString().split('.');
    const truncatedDecimalPart = decimalPart.slice(0, allowedDecimalPlaces);
    return Number(`${integerPart}.${truncatedDecimalPart}`);
  }
  return value;
};

/**
 * A number with thousands separators in the viewer's locale (1234567.5 reads 1,234,567.5), keeping the decimals it
 * has, or exactly `decimalPlaces` of them when set. Anything that is not a finite number is returned as it is.
 */
export const groupDigits = (value, decimalPlaces = null) => {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return value;
  const n = Number(value);
  if (!Number.isFinite(n)) return value;
  const places = Number(decimalPlaces);
  const fixed = decimalPlaces !== null && decimalPlaces !== undefined && Number.isFinite(places) && places >= 0;
  try {
    return new Intl.NumberFormat(undefined, {
      minimumFractionDigits: fixed ? Math.min(20, Math.floor(places)) : 0,
      maximumFractionDigits: fixed ? Math.min(20, Math.floor(places)) : 20,
    }).format(n);
  } catch {
    return value;
  }
};

/**
 * A displayed number with its prefix and suffix ("$" and "19.50" read "$19.50", "40" and "%" read "40%"). A minus sign
 * goes before the prefix ("-$4.25"). Empty values and missing affixes leave the value as it is.
 */
export const affixNumber = (text, prefix, suffix) => {
  if (text === null || text === undefined || text === '') return text;
  const before = typeof prefix === 'string' ? prefix : '';
  const after = typeof suffix === 'string' ? suffix : '';
  if (!before && !after) return text;
  const s = String(text);
  return s.startsWith('-') ? `-${before}${s.slice(1)}${after}` : `${before}${s}${after}`;
};

/**
 * NumberRenderer - Pure number value renderer with editing support
 *
 * Renders numeric values with increment/decrement controls, validation, and search highlighting.
 *
 * @param {Object} props
 * @param {number} props.value - The numeric value to render
 * @param {boolean} props.isEditable - Whether the value can be edited
 * @param {Function} props.onChange - Callback when value changes
 * @param {string} props.textColor - Text color
 * @param {string} props.horizontalAlignment - Horizontal alignment
 * @param {number} props.containerWidth - Container width for overlay
 * @param {boolean} props.darkMode - Whether dark mode is enabled
 * @param {number} props.decimalPlaces - Allowed decimal places
 * @param {boolean} props.isValid - Whether current value is valid
 * @param {string} props.validationError - Validation error message
 * @param {string} props.searchText - Search text for highlighting
 * @param {React.Component} props.SearchHighlightComponent - Optional component for search highlighting
 * @param {Object} props.validationConfig - Validation rule config (regex/minValue/maxValue/customRule),
 *                  used to validate the in-progress draft value while editing, ahead of the commit on blur.
 * @param {Function} props.onValidationChange - Reports the effective ({isValid, validationError}) —
 *                  draft-based while focused, prop-driven/committed otherwise — to a parent that
 *                  displays its own validation UI (e.g. KeyValuePair's row-level error text).
 */
export const NumberRenderer = ({
  value: initialValue,
  isEditable = false,
  onChange,
  textColor,
  horizontalAlignment = 'left',
  containerWidth,
  darkMode = false,
  decimalPlaces = null,
  thousandSeparator = false,
  prefix = '',
  suffix = '',
  isValid = true,
  validationError,
  searchText,
  SearchHighlightComponent,
  setIsEditing = noop,
  id,
  className,
  widgetType,
  validationConfig,
  onValidationChange,
}) => {
  const cellValue = decimalPlaces !== null ? removingExcessDecimalPlaces(initialValue, decimalPlaces) : initialValue;
  const [displayValue, setDisplayValue] = useState(cellValue);
  const [showOverlay, setShowOverlay] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const ref = useRef(null);

  const draftValidation =
    isFocused && validationConfig
      ? useStore.getState().validateWidget({
          validationObject: {
            regex: { value: validationConfig?.regex },
            minValue: { value: validationConfig?.minValue },
            maxValue: { value: validationConfig?.maxValue },
            customRule: { value: validationConfig?.customRule },
          },
          widgetValue: displayValue,
          customResolveObjects: { cellValue: displayValue },
        })
      : null;
  const effectiveIsValid = draftValidation ? draftValidation.isValid : isValid;
  const effectiveValidationError = draftValidation ? draftValidation.validationError : validationError;

  useEffect(() => {
    onValidationChange?.({ isValid: effectiveIsValid, validationError: effectiveValidationError });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveIsValid, effectiveValidationError]);

  useEffect(() => {
    setDisplayValue(cellValue);
  }, [cellValue]);

  useEffect(() => {
    setShowOverlay(hovered);
  }, [hovered]);

  const handleIncrement = (e) => {
    e.preventDefault();
    const newValue = (cellValue || 0) + 1;
    if (!isNaN(newValue)) {
      onChange?.(Number(newValue));
    }
  };

  const handleDecrement = (e) => {
    e.preventDefault();
    const newValue = (cellValue || 0) - 1;
    if (!isNaN(newValue)) {
      onChange?.(Number(newValue));
    }
  };

  const handleValueChange = (value) => {
    if (value === '' || value === null || value === undefined) {
      setDisplayValue('');
      onChange?.(null);
      return;
    }

    const numValue = Number(value);
    if (isNaN(numValue)) return;

    const processedValue = decimalPlaces !== null ? removingExcessDecimalPlaces(numValue, decimalPlaces) : numValue;
    setDisplayValue(processedValue);
    onChange?.(processedValue);
  };

  const getOverlay = () => (
    <div
      className={`overlay-cell-table ${darkMode ? 'dark-theme' : ''}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{ color: 'var(--text-primary)' }}
    >
      <span style={{ width: `${containerWidth}px` }}>
        {cellValue === null || cellValue === undefined ? '' : String(cellValue)}
      </span>
    </div>
  );

  const _showOverlay =
    ref?.current &&
    (ref?.current?.clientWidth < ref?.current?.children[0]?.offsetWidth ||
      ref?.current?.clientHeight < ref?.current?.children[0]?.offsetHeight);

  const renderText = (text) => {
    if (text === null || text === undefined) return '';
    if (SearchHighlightComponent) {
      return <SearchHighlightComponent text={String(text)} searchTerm={searchText} />;
    }
    return String(text);
  };

  if (isEditable) {
    return (
      <div className="h-100 w-100 d-flex flex-column justify-content-center position-relative">
        <input
          id={id}
          type="number"
          style={{
            color: textColor || 'inherit',
            outline: 'none',
            border: 'none',
            background: 'inherit',
            paddingRight: '20px',
          }}
          className={`${className} input-number h-100 ${!effectiveIsValid ? 'is-invalid' : ''}`}
          value={displayValue}
          onChange={(e) => setDisplayValue(e.target.value)}
          step={getInputStep(decimalPlaces)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              if (displayValue !== cellValue) {
                handleValueChange(displayValue);
              }
            }
          }}
          onBlur={() => {
            setIsEditing(false); // Required for KeyValuePair
            setIsFocused(false);
            if (displayValue !== cellValue) {
              handleValueChange(displayValue);
            }
          }}
          onFocus={(e) => {
            e.stopPropagation();
            setIsFocused(true);
          }}
        />
        <div className="arror-container">
          <div onMouseDown={handleIncrement}>
            <SolidIcon
              width="16px"
              style={{ top: '1px', right: '1px', zIndex: 3 }}
              className="numberinput-up-arrow-table"
              name="uparrow"
              fill="var(--icons-default)"
            />
          </div>
          <div onMouseDown={handleDecrement}>
            <SolidIcon
              style={{ right: '1px', bottom: '1px', zIndex: 3 }}
              width="16px"
              className="numberinput-down-arrow-table"
              name="downarrow"
              fill="var(--icons-default)"
            />
          </div>
        </div>
        {!effectiveIsValid && widgetType !== 'KeyValuePair' && (
          <ValidationErrorTooltip message={effectiveValidationError} />
        )}
      </div>
    );
  }

  return (
    <OverlayTrigger
      placement="bottom"
      overlay={_showOverlay ? getOverlay() : <div />}
      trigger={_showOverlay && ['hover', 'focus']}
      rootClose={true}
      show={_showOverlay && showOverlay}
    >
      <div
        className={`d-flex align-items-center h-100 w-100 justify-content-${determineJustifyContentValue(
          horizontalAlignment
        )}`}
        style={{ color: textColor || 'inherit', overflow: 'hidden' }}
        onMouseMove={() => !hovered && setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        ref={ref}
      >
        {renderText(affixNumber(thousandSeparator ? groupDigits(cellValue, decimalPlaces) : cellValue, prefix, suffix))}
      </div>
    </OverlayTrigger>
  );
};

export default NumberRenderer;
