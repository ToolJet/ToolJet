import { useState, useRef, useEffect } from 'react';
import { useGridStore } from '@/_stores/gridStore';
import { useShowValidationOnFormSubmit, useFormClear } from '@/AppBuilder/Widgets/Form/FormSignalContext';
//eslint-disable-next-line import/no-unresolved
import { formatPhoneNumberIntl } from 'react-phone-number-input';
import {
  parseValueToNumber,
  resolveDecimalPlaces,
  toCanonicalAmount,
} from '@/AppBuilder/Widgets/PhoneCurrency/constants';
import { getCountryCallingCodeSafe, toE164 } from '@/AppBuilder/Widgets/PhoneCurrency/utils';

export const getWidthTypeOfComponentStyles = (widthType, labelWidth, labelAutoWidth, alignment) => {
  return {
    width: !labelAutoWidth && widthType === 'ofComponent' && alignment === 'side' ? `${100 - labelWidth}%` : '100%',
    minWidth: !labelAutoWidth && widthType === 'ofComponent' && alignment === 'side' ? `20%` : undefined,
  };
};

export const getLabelWidthOfInput = (widthType, labelWidth) => {
  if (widthType === 'ofComponent') return labelWidth;
  return (labelWidth / 100) * 70;
};

export const getLabelFontSize = (labelFontSize, defaultSize = 12) => {
  const size = Number(labelFontSize);
  return `${Number.isFinite(size) && size > 0 ? size : defaultSize}px`;
};

export const getLabelHeight = (labelFontSize, defaultSize = 12) => {
  const size = Number(labelFontSize);
  return (Number.isFinite(size) && size > 0 ? size : defaultSize) + 8;
};

export const checkIfInputWidgetTypeIsDeprecated = (optionValue) => {
  return optionValue === 'ofField';
};

export const useInput = ({
  id,
  properties,
  styles,
  validation,
  validate,
  setExposedVariable,
  setExposedVariables,
  fireEvent,
  inputType,
  width,
  beforeSetInputValue,
  // Only the widgets that register a Read-only property opt in, so every other input built on this hook
  // keeps its exposed surface (no `isReadOnly`, no `setReadOnly`).
  supportsReadOnly = false,
}) => {
  /* ── PROPERTIES AND REFS ───────────────────────────────────────────────────────────────────────────── */

  const isInitialRender = useRef(true);
  const inputRef = useRef();
  const labelRef = useRef();
  const validateRef = useRef(validate);
  validateRef.current = validate;

  const beforeSetInputValueRef = useRef(beforeSetInputValue);
  beforeSetInputValueRef.current = beforeSetInputValue;

  const { loadingState, disabledState, readOnlyState, label, visibility: initialVisibility } = properties;
  const isResizing = useGridStore((state) => state.resizingComponentId === id);

  /* ── STATE ─────────────────────────────────────────────────────────────────────────────────────────── */

  const [value, setValue] = useState(properties.value ?? '');
  const [visibility, setVisibility] = useState(initialVisibility);
  const [loading, setLoading] = useState(loadingState);
  const [disable, setDisable] = useState(disabledState);
  // Read-only blocks the USER only: the field keeps its normal look, stays focusable and selectable, and values
  // the app writes (setText, Default value, Form reset) still land. Disable and Loading win over it on screen.
  const [readOnly, setReadOnlyState] = useState(supportsReadOnly && !!readOnlyState);
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;

  const numberFormat = properties?.numberFormat;
  const [country, setCountry] = useState(properties.defaultCountry || 'US');

  /* ── VALIDATION ────────────────────────────────────────────────────────────────────────────────────── */

  /**
   * The string a widget's rules are judged against, derived from the value the field holds.
   *
   * Declared once, and read by all three places a verdict is reached — the seed below, the
   * re-validation effect, and every write.
   *
   * Two callers need to override what they would otherwise read from state:
   *   - `forCountry`, so a country switch judges against the country being switched TO, whose
   *     state has not landed yet in the same tick;
   *   - `amount`, the currency library's own parsed number, used when a write already holds it
   *     rather than re-parsing the display string it just produced.
   */
  const toValidationValue = (val, { forCountry = country, amount } = {}) => {
    // Phone rules judge the national number: the dial code is not something a user typed.
    if (inputType === 'phone') return val?.replace(`+${getCountryCallingCodeSafe(forCountry)}`, '') ?? '';

    // Currency rules judge a canonical numeric STRING (e.g. "1234.56"), so a rule is written
    // against the amount rather than against whichever separators the format happens to use.
    if (inputType === 'currency') {
      const isEmpty = val === undefined || val === null || val === '';
      return isEmpty ? '' : String(amount ?? parseValueToNumber(val, numberFormat));
    }

    return val;
  };

  const [validationStatus, setValidationStatus] = useState(() => validate(toValidationValue(value)));
  const [showValidationError, setShowValidationError] = useState(false);
  useShowValidationOnFormSubmit(setShowValidationError);
  const [isFocused, setIsFocused] = useState(false);
  const [labelWidth, setLabelWidth] = useState(0);

  // A read-only field is never judged: the user could not fix what it reports. The raw verdict is kept so it
  // comes back the moment Read-only is turned off.
  const { isValid, validationError } = readOnly ? { isValid: true, validationError: '' } : validationStatus;
  const toExposedIsValid = (status) => (readOnlyRef.current ? true : status?.isValid);
  const isMandatory = validation?.mandatory ?? false;
  const decimalPlaces = resolveDecimalPlaces(properties?.decimalPlaces).places;

  /* ── LABEL WIDTH CALCULATION ───────────────────────────────────────────────────────────────────────── */

  useEffect(() => {
    if (labelRef?.current) {
      const absolutewidth = labelRef?.current?.getBoundingClientRect()?.width;
      setLabelWidth(absolutewidth);
    } else setLabelWidth(0);
  }, [
    isResizing,
    styles.width,
    styles.auto,
    styles.alignment,
    styles.iconVisibility,
    label?.length,
    isMandatory,
    styles.padding,
    styles.direction,
    styles.widthType,
    width,
    labelRef?.current?.getBoundingClientRect()?.width,
  ]);

  /* ── EXPOSED VARIABLES ─────────────────────────────────────────────────────────────────────────────── */

  // One effect per property, each guarded against the mount pass because the batch at the end of
  // this section publishes the initial values in a single write.

  useEffect(() => {
    if (isInitialRender.current) return;
    setExposedVariable('label', label);
  }, [label]);

  useEffect(() => {
    disable !== disabledState && setDisable(disabledState);
    if (isInitialRender.current) return;
    setExposedVariable('isDisabled', disabledState);
  }, [disabledState]);

  useEffect(() => {
    if (!supportsReadOnly) return;
    readOnly !== !!readOnlyState && setReadOnlyState(!!readOnlyState);
    if (isInitialRender.current) return;
    setExposedVariable('isReadOnly', !!readOnlyState);
  }, [readOnlyState]);

  useEffect(() => {
    if (isInitialRender.current) return;
    setExposedVariable('isValid', readOnly ? true : validationStatus?.isValid);
  }, [readOnly]);

  useEffect(() => {
    visibility !== properties.visibility && setVisibility(properties.visibility);
    if (isInitialRender.current) return;
    setExposedVariable('isVisible', properties.visibility);
  }, [properties.visibility]);

  useEffect(() => {
    loading !== loadingState && setLoading(loadingState);
    if (isInitialRender.current) return;
    setExposedVariable('isLoading', loadingState);
  }, [loadingState]);

  useEffect(() => {
    if (isInitialRender.current) return;
    setExposedVariable('isMandatory', isMandatory);
  }, [isMandatory]);

  useEffect(() => {
    if (isInitialRender.current) return;
    const validationStatus = validate(toValidationValue(value));
    setValidationStatus(validationStatus);
    setExposedVariable('isValid', toExposedIsValid(validationStatus));
  }, [validate]);

  useEffect(() => {
    if (inputType === 'phone') {
      const code = getCountryCallingCodeSafe(country);
      // The widget normalises the authored value against its DEFAULT country before this hook sees it,
      // so that is the code the value carries — not the current one
      const seedCode = getCountryCallingCodeSafe(properties.defaultCountry || 'US');
      setPhoneInputValue(toE164(properties.value, code, seedCode));
    } else if (inputType === 'currency') {
      setCurrencyInputValue(`${properties.value ?? ''}`);
    } else {
      setInputValue(properties.value ?? '');
    }
  }, [properties.value]);

  /* ── EXPOSED CSAs ──────────────────────────────────────────────────────────────────────────────────── */

  useEffect(() => {
    if (inputType !== 'phone') return;
    // `value`: bare national digits, or international with a dial code.
    setExposedVariable('setValue', async function (value, nextCountry = country) {
      const nextCode = getCountryCallingCodeSafe(nextCountry);
      const currentCode = getCountryCallingCodeSafe(country);
      // Ignore an invalid country, and build the E.164 value from the TARGET country's calling code.
      const targetCountry = nextCode ? nextCountry : country;
      const targetCode = nextCode ? nextCode : currentCode;
      setCountry(targetCountry);
      // The caller names the target country, but the value may still be written in the one the widget currently holds,
      // That is the code to strip; a value already in the target's own shape is already handled by `toE164`.
      setPhoneInputValue(toE164(value, targetCode, currentCode), targetCountry);
      fireEvent('onChange');
    });
  }, [inputType, country]);

  useEffect(() => {
    if (inputType !== 'currency') return;
    setExposedVariable('setValue', async function (value, countryCode = country) {
      // The same rule the Default value is normalized by, so an amount set by an action and the
      // identical amount authored in the inspector cannot end up as different numbers.
      const normalized = toCanonicalAmount(value, numberFormat, decimalPlaces);
      setCurrencyInputValue(normalized, normalized === '' ? undefined : Number(normalized));
      setCountry(countryCode);
      fireEvent('onChange');
    });
  }, [inputType, country, decimalPlaces, numberFormat]);

  useEffect(() => {
    const exposedVariables = {
      clear: async function () {
        clearValue({ revealValidation: true });
      },
      setFocus: async function () {
        inputRef.current.focus();
      },
      setBlur: async function () {
        inputRef.current.blur();
      },
      setVisibility: async function (state) {
        setVisibility(!!state);
        setExposedVariable('isVisible', !!state);
      },
      setDisable: async function (disable) {
        setDisable(!!disable);
        setExposedVariable('isDisabled', !!disable);
      },
      setLoading: async function (loading) {
        setLoading(!!loading);
        setExposedVariable('isLoading', !!loading);
      },
      label,
      isValid,
      value: properties.value ?? '',
      isMandatory,
      isLoading: loading,
      isVisible: visibility,
      isDisabled: disable,
    };

    if (inputType === 'TextInput') {
      exposedVariables.disable = async function (value) {
        setDisable(!!value);
        setExposedVariable('isDisabled', !!value);
      };
      exposedVariables.visibility = async function (value) {
        setVisibility(!!value);
        setExposedVariable('isVisible', !!value);
      };
    }

    if (supportsReadOnly) {
      exposedVariables.isReadOnly = readOnly;
      exposedVariables.setReadOnly = async function (value) {
        setReadOnlyState(!!value);
        setExposedVariable('isReadOnly', !!value);
      };
    }

    if (inputType !== 'phone' && inputType !== 'currency') {
      exposedVariables.setText = async function (text) {
        setInputValue(text);
        setShowValidationError(true);
        fireEvent('onChange');
      };
    }

    setExposedVariables(exposedVariables);
    isInitialRender.current = false;
  }, []);

  /* ── VALUE UPDATION —───────────────────────────────────────────────────────────────────────────────── */

  // Every value write lands here, whatever the widget.
  //  - A value has exactly three faces and they are named on the way in:
  //     what the field STORES, what apps SEE, and what the validator JUDGES.
  //  - Each setter below states all three in one call, so a widget can never update one of them and forget another
  //  - `extras` are published in the same batch when a widget has more to say than `value`.
  const writeValue = ({ state, exposed, extras, forValidation }) => {
    setValue(state);
    if (extras) setExposedVariables({ value: exposed, ...extras });
    else setExposedVariable('value', exposed);
    const validationStatus = validateRef.current(forValidation);
    setValidationStatus(validationStatus);
    setExposedVariable('isValid', toExposedIsValid(validationStatus));
  };

  // Generic value setter shared by all input types.
  // `beforeSetInputValue`, when passed to useInput(), lets a specific widget transform
  // the value before it's stored/exposed/validated —
  // every path that already goes through setInputValue picks this up for free.
  const setInputValue = (value) => {
    if (typeof beforeSetInputValueRef.current === 'function') {
      value = beforeSetInputValueRef.current(value);
    }
    // The identity case: what is stored, what is published and what is judged are one thing.
    writeValue({ state: value, exposed: value, forValidation: value });
  };

  // Phone-only value setter.
  // - `selectedCountry` defaults to the current country;
  // - a country switch passes the new one since the `country` state closure isn't updated yet in the same tick.
  const setPhoneInputValue = (value, selectedCountry = country) => {
    const countryCode = getCountryCallingCodeSafe(selectedCountry);
    const domesticNumber = toValidationValue(value, { forCountry: selectedCountry });
    writeValue({
      state: value,
      exposed: value,
      extras: {
        country: selectedCountry,
        countryCode: `+${countryCode}`,
        domesticNumber,
        formattedValue: formatPhoneNumberIntl(value), // Library util formats the E.164 value to a readable format.
      },
      forValidation: domesticNumber,
    });
  };

  // Currency-only value setter.
  // - `displayValue` is the format-specific string the field renders;
  // - `numericValue` is the format-agnostic number exposed to apps and used for validation;
  const setCurrencyInputValue = (displayValue, numericValue) => {
    const nextDisplay = displayValue ?? '';
    const nextNumber =
      nextDisplay === ''
        ? null
        : numericValue != null && !Number.isNaN(numericValue)
          ? numericValue
          : parseValueToNumber(nextDisplay, numberFormat);
    writeValue({
      state: nextDisplay,
      exposed: nextNumber,
      forValidation: toValidationValue(nextDisplay, { amount: nextNumber }),
    });
  };

  // `revealValidation` is off by default because `useFormClear` calls this with no arguments: a
  // Form reset puts the form back to its starting state and must not accuse every mandatory field
  // it just emptied. The `clear()` CSA opts in — an app author asserting a value is the same family
  // as `setText`, which already reveals, and without it a never-touched field is emptied into a
  // silently invalid state with nothing on screen to say so.
  const clearValue = ({ revealValidation = false } = {}) => {
    if (inputType === 'phone') setPhoneInputValue('');
    else if (inputType === 'currency') setCurrencyInputValue('');
    else setInputValue('');
    if (revealValidation) setShowValidationError(true);
    fireEvent('onChange');
  };

  /* ── DOM HANDLERS ──────────────────────────────────────────────────────────────────────────────────── */

  const handleChange = (e) => {
    if (readOnlyRef.current) return;
    setInputValue(e.target.value);
    fireEvent('onChange');
  };

  const handleBlur = (e) => {
    setShowValidationError(true);
    setIsFocused(false);
    e.stopPropagation();
    fireEvent('onBlur');
  };

  const handleFocus = (e) => {
    setIsFocused(true);
    e.stopPropagation();
    setTimeout(() => {
      fireEvent('onFocus');
    }, 0);
  };

  const handleKeyUp = (e) => {
    // A read-only field can be focused, but Enter on it is not a submission.
    if (e.key === 'Enter' && !readOnlyRef.current) {
      setInputValue(e.target.value);
      fireEvent('onEnterPressed');
    }
  };

  useFormClear(clearValue);

  /* ── EXPORT ────────────────────────────────────────────────────────────────────────────────────────── */

  return {
    inputRef,
    labelRef,
    value,
    visibility,
    loading,
    disable,
    readOnly,
    country,
    setCountry,
    showValidationError,
    setShowValidationError,
    isFocused,
    labelWidth,
    isValid,
    validationError,
    isMandatory,
    setInputValue,
    setPhoneInputValue,
    setCurrencyInputValue,
    handleChange,
    handleBlur,
    handleFocus,
    handleKeyUp,
  };
};
