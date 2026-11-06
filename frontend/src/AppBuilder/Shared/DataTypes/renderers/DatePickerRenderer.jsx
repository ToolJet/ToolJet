import React, { useState, useCallback, useEffect, useRef, forwardRef } from 'react';
import DatePickerComponent from 'react-datepicker';
import moment from 'moment-timezone';
import cx from 'classnames';
import toast from 'react-hot-toast';
import SolidIcon from '@/_ui/Icon/SolidIcons';
import CustomDatePickerHeader from '@/AppBuilder/Widgets/NewTable/_components/DataTypes/_components/CustomDatePickerHeader';
import 'react-datepicker/dist/react-datepicker.css';
import OverlayTrigger from 'react-bootstrap/OverlayTrigger';
import { ValidationErrorTooltip } from '../ValidationErrorTooltip';

const DISABLED_DATE_FORMAT = 'MM/DD/YYYY';

/**
 * DatepickerInput - Custom input component for the datepicker
 */
const DatepickerInput = forwardRef(
  ({ value, onClick, styles, readOnly, onInputChange, onInputFocus, id, placeholder }, ref) => (
    <div className="table-column-datepicker-input-container">
      {readOnly ? (
        <div className="h-100 w-100 overflow-hidden" style={{ color: styles?.color }}>
          {value}
        </div>
      ) : (
        <>
          <input
            className={cx('table-column-datepicker-input text-truncate', {
              'pointer-events-none': readOnly,
            })}
            value={value}
            onClick={onClick}
            ref={ref}
            style={styles}
            onChange={onInputChange}
            onFocus={onInputFocus}
            id={id}
            placeholder={placeholder}
          />
          {!readOnly && (
            <span className="cell-icon-display">
              <SolidIcon
                width="16"
                fill="var(--borders-strong)"
                name="calender"
                className="table-column-datepicker-input-icon"
              />
            </span>
          )}
        </>
      )}
    </div>
  )
);

/**
 * Get combined date/time format string
 */
export const getDateTimeFormat = (
  dateDisplayFormat,
  isTimeChecked,
  isTwentyFourHrFormatEnabled,
  isDateSelectionEnabled
) => {
  const timeFormat = isTwentyFourHrFormatEnabled ? 'HH:mm' : 'LT';
  if (isTimeChecked && !isDateSelectionEnabled) return timeFormat;
  return isTimeChecked ? `${dateDisplayFormat} ${timeFormat}` : dateDisplayFormat;
};

// The renderer emits edits in the display format (see computeDateString), so a value it handed out
// can't be read back with the parse format. Returns null when the value isn't in the display format.
export const parseDisplayedDate = ({
  value,
  dateDisplayFormat = 'MM/DD/YYYY',
  isTimeChecked,
  isTwentyFourHrFormatEnabled,
  isDateSelectionEnabled = true,
  timeZoneDisplay,
}) => {
  const format = getDateTimeFormat(
    dateDisplayFormat,
    isTimeChecked,
    isTwentyFourHrFormatEnabled,
    isDateSelectionEnabled
  );
  const momentObj =
    isTimeChecked && timeZoneDisplay ? moment.tz(value, format, true, timeZoneDisplay) : moment(value, format, true);
  return momentObj.isValid() ? momentObj.toDate() : null;
};

export const parseDate = ({
  value,
  parseDateFormat,
  timeZoneValue,
  timeZoneDisplay,
  unixTimestamp,
  parseInUnixTimestamp,
  isTimeChecked,
}) => {
  if (value === null || value === undefined || value === '') return null;

  // ISO 8601 strings (strict) and epoch millisecond numbers
  const parseAsIso = (input, timeZone) => {
    if (typeof input === 'number') return timeZone ? moment.tz(input, timeZone) : moment(input);
    return timeZone ? moment.tz(input, moment.ISO_8601, true, timeZone) : moment(input, moment.ISO_8601, true);
  };

  // moment.unix() coerces ' ', true and [] to 0/1 (a valid 1970 date); only real numbers should parse
  const toUnixSeconds = (input) => {
    if (typeof input === 'number') return input;
    return typeof input === 'string' && input.trim() !== '' ? Number(input) : NaN;
  };

  let momentObj;
  if (parseInUnixTimestamp && unixTimestamp) {
    momentObj = unixTimestamp === 'seconds' ? moment.unix(toUnixSeconds(value)) : moment(Number(value));
  } else if (isTimeChecked && timeZoneValue && timeZoneDisplay) {
    momentObj = moment.tz(value, parseDateFormat, true, timeZoneValue);
    if (!momentObj.isValid()) momentObj = parseAsIso(value, timeZoneValue);
    if (!momentObj.isValid()) momentObj = moment.tz(value, parseDateFormat, timeZoneValue);
    momentObj = momentObj.tz(timeZoneDisplay);
  } else {
    momentObj = moment(value, parseDateFormat, true);
    if (!momentObj.isValid()) momentObj = parseAsIso(value);
    if (!momentObj.isValid()) momentObj = moment(value, parseDateFormat);
  }

  return momentObj?.isValid() ? momentObj.toDate() : null;
};

/**
 * DatePickerRenderer - Pure datepicker renderer with editing support
 *
 * Renders date values with optional editing via react-datepicker.
 * Supports timezones, time selection, and various date formats.
 *
 * @param {Object} props
 * @param {any} props.value - The date value to render
 * @param {Function} props.onChange - Callback when value changes
 * @param {boolean} props.isEditable - Whether the value can be edited
 * @param {string} props.dateDisplayFormat - Format to display the date
 * @param {string} props.parseDateFormat - Format to parse the date
 * @param {boolean} props.isTimeChecked - Whether to show time selector
 * @param {boolean} props.isDateSelectionEnabled - Whether date selection is enabled
 * @param {boolean} props.isTwentyFourHrFormatEnabled - Use 24hr time format
 * @param {string} props.timeZoneValue - Source timezone
 * @param {string} props.timeZoneDisplay - Display timezone
 * @param {string} props.unixTimestamp - Unix timestamp format ('seconds' or 'milliseconds')
 * @param {boolean} props.parseInUnixTimestamp - Parse as unix timestamp
 * @param {Array} props.disabledDates - Array of disabled dates
 * @param {string} props.textColor - Text color
 * @param {boolean} props.darkMode - Whether dark mode is enabled
 * @param {number} props.containerWidth - Container width for overlay
 * @param {boolean} props.isValid - Whether current value is valid
 * @param {string} props.validationError - Validation error message
 */
export const DatePickerRenderer = ({
  value,
  onChange,
  isEditable = false,
  dateDisplayFormat = 'MM/DD/YYYY',
  parseDateFormat,
  isTimeChecked = false,
  isDateSelectionEnabled = true,
  isTwentyFourHrFormatEnabled = false,
  timeZoneValue,
  timeZoneDisplay,
  unixTimestamp = 'seconds',
  parseInUnixTimestamp,
  disabledDates,
  textColor,
  darkMode = false,
  containerWidth,
  isValid = true,
  validationError,
  setIsInputFocused,
  isInputFocused,
  placeholder,
  // where the calendar renders; a modal dialog passes an element inside itself, or its calendar sits underneath
  portalId = 'component-portal',
  widgetType,
  id,
}) => {
  const [date, setDate] = useState(null);
  const [excludedDates, setExcludedDates] = useState([]);
  //   const [isInputFocused, setIsInputFocused] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const [showOverlay, setShowOverlay] = useState(false);
  const [hovered, setHovered] = useState(false);
  const dateInputRef = useRef(null);
  const ref = useRef(null);
  const textRef = useRef(null);
  // Ref to track if date change was already handled (prevents double-call from onChange + onCalendarClose)
  const dateChangeHandledRef = useRef(false);
  // Last value emitted via onChange, so it isn't re-parsed when it comes back in as `value`
  const lastEmittedRef = useRef({ value: undefined, date: undefined });

  const readOnly = !isEditable;

  const computeDateString = useCallback(
    (date) => {
      if (date === null && !value) return '';
      if (!isDateSelectionEnabled && !isTimeChecked) return '';
      if (date === null) return 'Invalid date';

      const timeFormat = isTwentyFourHrFormatEnabled ? 'HH:mm' : 'LT';
      const selectedDateFormat = isTimeChecked ? `${dateDisplayFormat} ${timeFormat}` : dateDisplayFormat;

      if (isDateSelectionEnabled) {
        if (isTimeChecked && parseInUnixTimestamp && unixTimestamp) {
          return timeZoneDisplay
            ? moment(date).tz(timeZoneDisplay).format(selectedDateFormat)
            : moment(date).format(selectedDateFormat);
        }
        if (isTimeChecked && timeZoneDisplay) {
          return moment(date).tz(timeZoneDisplay).format(selectedDateFormat);
        }
        return moment(date).format(selectedDateFormat);
      }

      if (!isDateSelectionEnabled && isTimeChecked) {
        return moment(date).format(timeFormat);
      }
    },
    [
      value,
      isDateSelectionEnabled,
      isTimeChecked,
      isTwentyFourHrFormatEnabled,
      dateDisplayFormat,
      parseInUnixTimestamp,
      unixTimestamp,
      timeZoneDisplay,
    ]
  );

  const handleDateChange = useCallback(
    (newDate) => {
      if (!newDate || Number.isNaN(new Date(newDate).getTime())) {
        setDate(null);
        lastEmittedRef.current = { value: null, date: null };
        onChange?.(null);
        return;
      }

      const isUnixMs = unixTimestamp === 'milliseconds';
      let processedValue = newDate;
      if (parseInUnixTimestamp && unixTimestamp) {
        processedValue = isUnixMs ? moment(newDate).valueOf() : moment(newDate).unix();
      }

      const parsedDate = parseDate({
        value: processedValue,
        parseDateFormat: getDateTimeFormat(
          parseDateFormat,
          isTimeChecked,
          isTwentyFourHrFormatEnabled,
          isDateSelectionEnabled
        ),
        timeZoneValue,
        timeZoneDisplay,
        unixTimestamp,
        parseInUnixTimestamp,
        isTimeChecked,
      });

      setDate(parsedDate);
      const emittedValue =
        parseInUnixTimestamp && unixTimestamp
          ? isUnixMs
            ? moment(parsedDate).valueOf()
            : moment(parsedDate).unix()
          : computeDateString(parsedDate);
      lastEmittedRef.current = { value: emittedValue, date: parsedDate };
      onChange?.(emittedValue);
    },
    [
      parseInUnixTimestamp,
      unixTimestamp,
      parseDateFormat,
      isTimeChecked,
      isTwentyFourHrFormatEnabled,
      isDateSelectionEnabled,
      timeZoneValue,
      timeZoneDisplay,
      onChange,
      computeDateString,
    ]
  );

  const handleInputDateChange = useCallback(
    (value) => {
      const typedFormat = getDateTimeFormat(
        dateDisplayFormat,
        isTimeChecked,
        isTwentyFourHrFormatEnabled,
        isDateSelectionEnabled
      );
      const typedMoment =
        isTimeChecked && timeZoneDisplay ? moment.tz(value, typedFormat, timeZoneDisplay) : moment(value, typedFormat);
      // Unparseable text is discarded, so the input reverts to the previous value.
      if (value && !typedMoment.isValid()) return;
      const typedDay = typedMoment.format('YYYY-MM-DD');
      if (excludedDates.some((excluded) => moment(excluded).format('YYYY-MM-DD') === typedDay)) {
        toast.error(`${typedMoment.format(DISABLED_DATE_FORMAT)} is a disabled date. Please enter a valid date`);
        return;
      }
      handleDateChange(typedMoment.toDate());
    },
    [
      dateDisplayFormat,
      isTimeChecked,
      isTwentyFourHrFormatEnabled,
      isDateSelectionEnabled,
      timeZoneDisplay,
      handleDateChange,
      excludedDates,
    ]
  );

  // Initialize date from value
  useEffect(() => {
    if (lastEmittedRef.current.value !== undefined && value === lastEmittedRef.current.value) {
      setDate(lastEmittedRef.current.date);
      return;
    }
    const parsedDate = parseDate({
      value,
      parseDateFormat: getDateTimeFormat(
        parseDateFormat,
        isTimeChecked,
        isTwentyFourHrFormatEnabled,
        isDateSelectionEnabled
      ),
      timeZoneValue,
      timeZoneDisplay,
      unixTimestamp,
      parseInUnixTimestamp,
      isTimeChecked,
    });
    setDate(parsedDate);
  }, [
    value,
    parseDateFormat,
    isTimeChecked,
    isTwentyFourHrFormatEnabled,
    isDateSelectionEnabled,
    timeZoneValue,
    timeZoneDisplay,
    unixTimestamp,
    parseInUnixTimestamp,
  ]);

  // Handle disabled dates
  useEffect(() => {
    const excludedDates = Array.isArray(disabledDates)
      ? disabledDates
          .filter((date) => moment(date, DISABLED_DATE_FORMAT).isValid())
          .map((date) => moment(date, DISABLED_DATE_FORMAT).toDate())
      : [];
    setExcludedDates(excludedDates);
  }, [disabledDates]);

  useEffect(() => {
    setShowOverlay(hovered);
  }, [hovered]);

  const getOverlay = () => (
    <div
      className={`overlay-cell-table ${darkMode ? 'dark-theme' : ''}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{ color: 'var(--text-primary)' }}
    >
      <span style={{ width: `${containerWidth}px` }}>{computeDateString(date)}</span>
    </div>
  );

  const _showOverlay =
    ref?.current &&
    textRef?.current &&
    (ref.current.clientWidth < textRef.current.offsetWidth || ref.current.clientHeight < textRef.current.offsetHeight);

  return (
    <OverlayTrigger
      placement="bottom"
      overlay={_showOverlay ? getOverlay() : <div />}
      trigger={_showOverlay && ['hover', 'focus']}
      rootClose={true}
      show={_showOverlay && showOverlay && !isInputFocused}
    >
      <div
        className={cx('h-100 d-flex flex-column justify-content-center', {
          'align-items-center': widgetType !== 'KeyValuePair',
          'w-100': widgetType === 'KeyValuePair',
          'is-invalid': !isValid,
        })}
        onMouseMove={() => !hovered && setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        ref={ref}
      >
        {/* Hidden span to measure text width */}
        <span
          ref={textRef}
          style={{
            position: 'absolute',
            visibility: 'hidden',
            whiteSpace: 'nowrap',
            fontSize: 'inherit',
            fontFamily: 'inherit',
          }}
        >
          {computeDateString(date)}
        </span>
        <DatePickerComponent
          className="input-field form-control validation-without-icon px-2"
          popperClassName={cx('tj-table-datepicker', {
            'tj-timepicker-widget': !isDateSelectionEnabled && isTimeChecked,
            'tj-datepicker-widget': isDateSelectionEnabled,
            'theme-dark dark-theme': darkMode,
          })}
          selected={date}
          onChange={(date, e) => {
            // Mark that date change was handled via picker selection
            dateChangeHandledRef.current = true;
            setIsInputFocused(false);
            handleDateChange(date);
            e?.stopPropagation();
          }}
          value={isInputFocused ? inputValue : computeDateString(date)}
          // react-datepicker hands this to the custom input as its placeholder
          placeholderText={placeholder}
          dateFormat={!isDateSelectionEnabled && isTimeChecked ? 'HH:mm' : dateDisplayFormat}
          customInput={
            <DatepickerInput
              ref={dateInputRef}
              readOnly={readOnly}
              styles={{ color: textColor }}
              onInputChange={(e) => {
                setIsInputFocused(true);
                setInputValue(e.target.value);
              }}
              onInputFocus={() => setInputValue(computeDateString(date))}
              id={id}
            />
          }
          portalId={portalId}
          showTimeSelect={isTimeChecked}
          showTimeSelectOnly={!isDateSelectionEnabled && isTimeChecked}
          showMonthDropdown
          showYearDropdown
          dropdownMode="select"
          excludeDates={excludedDates}
          showPopperArrow={false}
          renderCustomHeader={(headerProps) => <CustomDatePickerHeader {...headerProps} />}
          shouldCloseOnSelect
          readOnly={readOnly}
          popperProps={{ strategy: 'fixed' }}
          timeIntervals={15}
          timeFormat={isTwentyFourHrFormatEnabled ? 'HH:mm' : 'h:mm aa'}
          onCalendarOpen={() => {
            // Reset the flag when calendar opens
            dateChangeHandledRef.current = false;
          }}
          onCalendarClose={() => {
            // Only handle input date change if onChange wasn't already called
            const isInputEdited = inputValue !== computeDateString(date);
            if (isInputFocused && isInputEdited && !dateChangeHandledRef.current) {
              handleInputDateChange(inputValue);
            }
            setIsInputFocused(false);
            dateChangeHandledRef.current = false;
          }}
        />
        {isEditable && !isValid && widgetType !== 'KeyValuePair' && (
          <ValidationErrorTooltip message={validationError} className="invalid-feedback-date" />
        )}
      </div>
    </OverlayTrigger>
  );
};

export default DatePickerRenderer;
