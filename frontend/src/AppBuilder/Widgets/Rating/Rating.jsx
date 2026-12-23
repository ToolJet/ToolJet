import './rating.scss';
import React from 'react';
import { themedShadow } from '@/AppBuilder/_helpers/themeStyles';
import { useTrail } from '@react-spring/web';
import Label from '@/_ui/Label';
import RatingIcon from './RatingIcon';
import {
  getLabelFontSize,
  getLabelWidthOfInput,
  getWidthTypeOfComponentStyles,
} from '@/AppBuilder/Widgets/BaseComponents/hooks/useInput';
import classNames from 'classnames';
import Loader from '@/ToolJetUI/Loader/Loader';
import { useExposeState } from '@/AppBuilder/_hooks/useExposeVariables';
import { useFormClear, useShowValidationOnFormSubmit } from '@/AppBuilder/Widgets/Form/FormSignalContext';

export const checkIfStarRatingLabelTypeIsDeprecated = (value) => {
  return value === 'legacy';
};

export const Rating = ({
  properties,
  styles,
  fireEvent,
  setExposedVariable,
  setExposedVariables,
  darkMode,
  dataCy,
  id,
  validation,
  validate,
  componentName,
}) => {
  const {
    iconType = 'stars',
    label,
    defaultSelected = 3,
    maxRating = 5,
    allowHalfStar = false,
    tooltips = [],
    allowEditing = true,
    loadingState = false,
    visibility = true,
    disabledState,
  } = properties;

  const {
    labelStyle,
    textColor: selectedBgColorStars,
    boxShadow: savedBoxShadow,
    boxShadowStyle,
    alignment,
    direction,
    auto,
    labelWidth,
    widthType,
    labelColor: labelTextColor,
    selectedBackgroundHearts,
    unselectedBackground,
    labelFontSize,
  } = styles;
  // The theme shadow (or this widget's own) as CSS.
  const boxShadow = themedShadow(boxShadowStyle, savedBoxShadow);

  const labelFontSizeValue = getLabelFontSize(labelFontSize);

  const { isDisabled, isVisible, isLoading } = useExposeState(
    loadingState,
    visibility,
    disabledState,
    setExposedVariables,
    setExposedVariable
  );

  // Generate unique ID for ARIA labelling
  const reactId = React.useId();
  const [announceValue, setAnnounceValue] = React.useState('');

  // Validations
  const isMandatory = validation?.mandatory ?? false;
  const [userInteracted, setUserInteracted] = React.useState(false);
  useShowValidationOnFormSubmit(setUserInteracted);
  const [validationStatus, setValidationStatus] = React.useState(
    () => validate?.(defaultSelected) ?? { isValid: true }
  );
  const { isValid, validationError } = validationStatus;

  // Whole, finite icons only: a fractional or infinite count cannot size the animation trail
  // and throws out of render. `{{1/0}}` arrives as Infinity, which is truthy and not < 0.
  // Coerced first, because the registered definition ships maxRating as the string '5'.
  const _numericMaxRating = Number(maxRating);
  const _maxRating = !Number.isFinite(_numericMaxRating) || _numericMaxRating < 0 ? 0 : Math.floor(_numericMaxRating);

  const labelColorStyle = labelTextColor === '#333' ? (darkMode ? '#fff' : '#333') : labelTextColor;
  // The radiogroup is named by whichever label arm renders one; without this it ships anonymous.
  // Per mounted instance, not per component id: ListView gives every row the same component id,
  // so `${id}-label` would collide across rows and name them all after the first.
  const labelElementId = `${reactId}-label`;
  const hasRenderedLabel = !!label && (labelStyle === 'legacy' || auto || labelWidth > 0);
  const animatedStars = useTrail(_maxRating, {
    config: {
      friction: 22,
      tension: 500,
    },
    from: {
      opacity: 0,
      transform: 'scale(0.8)',
    },
    opacity: 1,
    transform: 'scale(1)',
  });

  // -1 cos code is considering index from 0,1,2.....
  const [currentRatingIndex, setRatingIndex] = React.useState(defaultSelected - 1);
  const [hoverIndex, setHoverIndex] = React.useState(null);
  const labelRef = React.useRef(null);

  const defaultAlignment = alignment === 'side' || alignment === 'top' ? alignment : 'side';

  const _width = getLabelWidthOfInput(widthType, labelWidth); // Max width which label can go is 70% for better UX calculate width based on this value

  function handleClick(idx) {
    // +1 cos code is considering index from 0,1,2.....
    const newValue = idx + 1;

    const ratingText = `${newValue} out of ${_maxRating} ${iconType === 'stars' ? 'stars' : 'hearts'}`;

    // On change reports a CHANGE of rating, not the click.
    // but the activation is still confirmed to a screen reader, since silence there reads as "did that register?".
    setUserInteracted(true);

    if (newValue === currentRatingIndex + 1) {
      setAnnounceValue(ratingText);
      return;
    }

    setExposedVariable('value', newValue);
    applyValidation(newValue);
    fireEvent('onChange');

    // Announced after the rating is registered, so the live region never describes a value that was not committed.
    setAnnounceValue(ratingText);
  }

  const getActive = (index) => {
    if (hoverIndex !== null) return index <= hoverIndex;
    return index <= currentRatingIndex;
  };

  const isHalfIcon = (index) => {
    if (hoverIndex !== null) return false;
    return index - 0.5 === currentRatingIndex;
  };

  const getTooltip = (index) => {
    if (tooltips && Array.isArray(tooltips) && tooltips.length > 0) return tooltips[index];
    return '';
  };

  // Only clamp against a real star count. maxRating is usually a binding, and a
  // degenerate or still-resolving 0 would otherwise wipe a live rating to 0 and
  // never restore it once the binding resolved.
  const clampToRange = (v) => (_maxRating > 0 && typeof v === 'number' ? Math.min(Math.max(v, 0), _maxRating) : v);

  // Memoised on the star count as well as the default, so the EXPOSED action never clamps
  // against a maximum that has since moved. The clamp below is the one ACT-004 already
  // promises at call time; capturing `_maxRating` at mount would silently restore a rating
  // above the icons actually rendered.
  const resetValue = React.useCallback(() => {
    const clamped = clampToRange(defaultSelected);
    setRatingIndex(clamped - 1);
    setExposedVariable('value', clamped);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultSelected, _maxRating, setExposedVariable]);

  const setValue = React.useCallback(
    (value) => {
      // Input validation: only accept numbers or numeric strings
      let numericValue;

      if (typeof value === 'number') {
        if (!Number.isFinite(value)) {
          return; // Reject NaN and Infinity, like every other unusable input below
        }
        numericValue = value;
      } else if (typeof value === 'string') {
        // Check if string represents a valid number
        const parsed = parseFloat(value);
        if (isNaN(parsed) || value.trim() === '' || !isFinite(parsed)) {
          return; // Reject invalid string values
        }
        numericValue = parsed;
      } else {
        return; // Reject any other data types (objects, arrays, etc.)
      }

      // Helper function to round to nearest half
      const roundToNearestHalf = (num) => {
        return Math.round(num * 2) / 2;
      };

      // Helper function to round using floor/ceil based on decimal part
      const roundWithoutHalf = (num) => {
        const decimal = num % 1;
        if (decimal === 0) return num;

        // If decimal is >= 0.5, round up (ceil), otherwise round down (floor)
        return decimal >= 0.5 ? Math.ceil(num) : Math.floor(num);
      };

      let processedValue = numericValue;

      // Handle decimal values based on allowHalfStar setting
      if (numericValue % 1 !== 0) {
        if (allowHalfStar) {
          // Round to nearest half (e.g., 4.25-4.75 → 4.5)
          processedValue = roundToNearestHalf(numericValue);
        } else {
          // Round using floor/ceil logic
          processedValue = roundWithoutHalf(numericValue);
        }
      }

      // Ensure the value is within valid range
      processedValue = Math.max(0, Math.min(processedValue, _maxRating));

      setRatingIndex(processedValue - 1);
      setExposedVariable('value', processedValue);
    },
    [allowHalfStar, _maxRating, setExposedVariable]
  );

  React.useEffect(() => {
    setExposedVariable('label', label);
    setExposedVariable('setValue', setValue);
  }, [setValue, allowHalfStar, _maxRating, label, setExposedVariable]);

  // One writer for validity: every path that changes the rating lands here.
  const applyValidation = React.useCallback(
    (value) => {
      const status = validate?.(value) ?? { isValid: true };
      setValidationStatus(status);
      setExposedVariable('isValid', status?.isValid ?? true);
      return status;
    },
    [validate, setExposedVariable]
  );

  React.useEffect(() => {
    setExposedVariable('isMandatory', isMandatory);
  }, [isMandatory, setExposedVariable]);

  // When the star count moves, pull the LIVE rating inside it.
  // Deliberately not the resetValue effect: re-running that would republish the configured default.
  React.useEffect(() => {
    const current = currentRatingIndex + 1;
    if (!Number.isFinite(current)) return;
    const clamped = clampToRange(current);
    if (clamped !== current) {
      setRatingIndex(clamped - 1);
      setExposedVariable('value', clamped);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [_maxRating]);

  React.useEffect(() => {
    applyValidation(currentRatingIndex + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentRatingIndex, isMandatory]);

  React.useEffect(() => {
    resetValue();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultSelected]);

  // Registration is deliberately split from the automatic reset above. The reset must fire
  // ONLY when the configured default changes — re-running it when the star count moves would
  // republish the default over a live rating, which is what BIND-003 forbids — but the
  // exposed action still has to be refreshed whenever the count moves.
  React.useEffect(() => {
    setExposedVariable('resetValue', resetValue);
  }, [resetValue, setExposedVariable]);

  useFormClear(() => {
    setRatingIndex(-1);
    setExposedVariable('value', 0);
  });

  const _renderRatingWidget = () => {
    return (
      <>
        {/*Accessibility : Live region for announcing rating changes */}
        <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {announceValue}
        </div>

        <div
          role="radiogroup"
          id={`component-${id}`}
          aria-labelledby={hasRenderedLabel ? labelElementId : undefined}
          aria-label={!auto && labelWidth == 0 && label?.length != 0 ? label : undefined}
          aria-required={isMandatory}
          aria-disabled={isDisabled}
          aria-hidden={!isVisible}
          className="rating-widget-group"
        >
          <div
            className="rating-widget-group-inner d-flex"
            onMouseLeave={() => setHoverIndex(null)}
            style={{
              flexWrap: 'wrap',
              gap: '6px',
              //  paddingTop: iconType === 'hearts' ? '0.7px' : '0px'
            }}
          >
            {animatedStars.map((props, index) => {
              const ratingValue = index + 1;
              const isSelected = index <= currentRatingIndex;
              const ariaLabel = `${ratingValue} out of ${_maxRating} ${iconType === 'stars' ? 'stars' : 'hearts'}${
                getTooltip(index) ? `, ${getTooltip(index)}` : ''
              }`;

              return (
                <RatingIcon
                  tooltip={getTooltip(index)}
                  active={getActive(index)}
                  isHalfIcon={isHalfIcon(index)}
                  maxRating={_maxRating}
                  onClick={(e, idx) => {
                    e.stopPropagation();
                    setRatingIndex(idx);
                    handleClick(idx);
                  }}
                  allowHalfStar={allowHalfStar}
                  key={index}
                  index={index}
                  color={iconType === 'stars' ? selectedBgColorStars : selectedBackgroundHearts}
                  style={{ ...props }}
                  setHoverIndex={setHoverIndex}
                  unselectedBackground={unselectedBackground}
                  iconType={iconType}
                  allowEditing={allowEditing}
                  currentRatingIndex={currentRatingIndex}
                  ariaLabel={ariaLabel}
                  isSelected={isSelected}
                  ratingValue={ratingValue}
                  isDisabled={isDisabled}
                />
              );
            })}
          </div>
        </div>
      </>
    );
  };

  const renderValidationError = () =>
    !isValid && isVisible && userInteracted ? (
      <div
        data-cy={`${String(componentName).toLowerCase()}-invalid-feedback`}
        style={{ color: 'var(--cc-error-systemStatus)', fontSize: '11px', fontWeight: '400', lineHeight: '16px' }}
      >
        {validationError}
      </div>
    ) : null;

  if (labelStyle === 'legacy') {
    return (
      <div
        data-disabled={isDisabled}
        className="star-rating"
        style={{ display: isVisible ? '' : 'none', boxShadow }}
        data-cy={dataCy}
      >
        <span
          id={labelElementId}
          className={label && `label form-check-label col-auto`}
          style={{ color: labelColorStyle }}
        >
          {label}
        </span>
        <div className="col px-1 py-0 mt-0">
          {isLoading ? (
            <Loader style={{ right: '50%', zIndex: 3, position: 'absolute' }} width="20" />
          ) : (
            _renderRatingWidget()
          )}
          {renderValidationError()}
        </div>
      </div>
    );
  }

  return (
    <div
      data-disabled={isDisabled}
      className={classNames('star-rating-container d-flex', {
        'flex-column':
          defaultAlignment === 'top' &&
          ((labelWidth != 0 && label?.length != 0) || (auto && labelWidth == 0 && label && label?.length != 0)),
        // 'align-items-center': defaultAlignment !== 'top',
        'flex-row-reverse': direction === 'right' && defaultAlignment === 'side',
        'text-right': direction === 'right' && defaultAlignment === 'top',
        invisible: !isVisible,
      })}
      style={{
        boxShadow,
        position: 'relative',
      }}
      data-cy={dataCy}
    >
      <Label
        label={label}
        width={labelWidth}
        labelRef={labelRef}
        color={labelColorStyle}
        defaultAlignment={defaultAlignment}
        direction={direction}
        auto={auto}
        isMandatory={isMandatory}
        _width={_width}
        widthType={widthType}
        top={alignment !== 'top' && '1px'}
        inputId={`component-${id}`}
        id={labelElementId}
        fontSize={labelFontSizeValue}
      />

      <div
        style={{
          display: 'flex',
          justifyContent: defaultAlignment === 'top' && direction === 'right' ? 'flex-end' : 'flex-start',
          ...getWidthTypeOfComponentStyles(widthType, labelWidth, auto, alignment),
        }}
      >
        {isLoading ? (
          <Loader style={{ right: '50%', zIndex: 3, position: 'absolute', top: 0 }} width="20" />
        ) : (
          <>
            {_renderRatingWidget()}
            {renderValidationError()}
          </>
        )}
      </div>
    </div>
  );
};
