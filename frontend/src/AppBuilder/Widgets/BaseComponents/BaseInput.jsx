import React, { forwardRef } from 'react';
import { themedRadius, themedShadow } from '@/AppBuilder/_helpers/themeStyles';
import Label from '@/_ui/Label';
import Loader from '@/ToolJetUI/Loader/Loader';
import TablerIcon from '@/_ui/Icon/TablerIcon';
import { IconX } from '@tabler/icons-react';
import { cn } from '@/lib/utils';
import { getModifiedColor } from '@/AppBuilder/Widgets/utils';
import { BOX_PADDING } from '../../AppCanvas/appCanvasConstants';
import {
  getLabelFontSize,
  getLabelHeight,
  getLabelWidthOfInput,
  getWidthTypeOfComponentStyles,
} from './hooks/useInput';

import './baseInput.scss';

const RenderInput = forwardRef((props, ref) => {
  const { inputType, ...restProps } = props;

  return inputType !== 'textarea' ? <input {...restProps} ref={ref} /> : <textarea rows={1} {...restProps} ref={ref} />;
});

export const BaseInput = ({
  height,
  styles,
  properties,
  darkMode,
  componentName,
  dataCy,
  // From useInput hook
  inputRef,
  labelRef,
  visibility,
  loading,
  labelWidth,
  validationError,
  showValidationError,
  isFocused,
  isMandatory,
  disable,
  readOnly,
  value,
  handleChange,
  handleBlur,
  handleFocus,
  handleKeyUp,
  isValid,
  // Input specific props
  inputType = 'text',
  additionalInputProps = {},
  rightIcon,
  isDynamicHeightEnabled,
  id,
  classes = null,
  showClearBtn,
  onClear,
  clearButtonRightOffset = 0,
  getCustomStyles,
}) => {
  const {
    padding,
    borderRadius,
    borderRadiusStyle,
    borderColor,
    backgroundColor,
    textColor,
    placeholderTextColor,
    boxShadow,
    boxShadowStyle,
    width,
    alignment,
    direction,
    color,
    auto,
    errTextColor,
    iconColor,
    accentColor,
    iconVisibility: showLeftIcon,
    icon,
    widthType,
    labelFontSize,
  } = styles;

  const { label, placeholder } = properties;
  const labelFontSizeValue = getLabelFontSize(labelFontSize);
  const _width = getLabelWidthOfInput(widthType, width);
  const defaultAlignment = alignment === 'side' || alignment === 'top' ? alignment : 'side';
  const hasLabel = (label?.length > 0 && width > 0) || (auto && width == 0 && label && label?.length != 0);
  const hasValue = value !== '' && value !== null && value !== undefined;
  // Disable and Loading win over Read-only: a field that is both keeps today's disabled look.
  const isReadOnly = !!readOnly && !disable && !loading;
  const shouldShowClearBtn = showClearBtn && hasValue && !disable && !loading && !isReadOnly;
  const shouldOverridePlaceholderTextColor =
    typeof placeholderTextColor === 'string' &&
    placeholderTextColor.length > 0 &&
    placeholderTextColor !== 'var(--cc-placeholder-text)';
  const shouldUsePlaceholderTextColorForIcon =
    shouldOverridePlaceholderTextColor &&
    (!iconColor || iconColor === 'var(--cc-default-icon)' || iconColor === '#CFD3D859');
  const computedIconColor = shouldUsePlaceholderTextColorForIcon
    ? placeholderTextColor
    : iconColor !== '#CFD3D859'
      ? iconColor
      : 'var(--icons-weak-disabled)';

  const inputStyles = {
    color: !['#1B1F24', '#000', '#000000ff'].includes(textColor)
      ? textColor
      : disable || loading
        ? 'var(--text-disabled)'
        : 'var(--text-primary)',
    textOverflow: 'ellipsis',
    backgroundColor: 'inherit',
    ...(shouldOverridePlaceholderTextColor && { '--cc-placeholder-text': placeholderTextColor }),
  };

  let loaderStyle;
  // for textarea loader position is fixed on top right of input box.
  if (inputType !== 'textarea') {
    loaderStyle = {
      zIndex: 3,
    };
  } else {
    loaderStyle = {
      zIndex: 3,
      alignSelf: 'start',
    };
  }

  const finalStyles = getCustomStyles ? getCustomStyles(inputStyles) : inputStyles;
  const clearButtonBaseRight =
    direction === 'right' && defaultAlignment === 'side' && hasLabel ? `${labelWidth + 11}px` : '11px';
  const clearButtonRight =
    clearButtonRightOffset > 0 ? `calc(${clearButtonBaseRight} + ${clearButtonRightOffset}px)` : clearButtonBaseRight;
  const clearButtonTop =
    inputType === 'textarea'
      ? defaultAlignment === 'top'
        ? '30px'
        : '10px'
      : defaultAlignment === 'top' && hasLabel
        ? // Half the label's own height: the button is positioned against the whole widget,
          // so it must be pushed down by half of whatever the top-aligned label consumes to
          // land on the middle of the field. A fixed 10px was only correct at the 12px default.
          `calc(50% + ${getLabelHeight(labelFontSize) / 2}px)`
        : '50%';
  const clearButtonTransform = inputType === 'textarea' ? 'none' : 'translateY(-50%)';
  const clearButton = shouldShowClearBtn ? (
    <button
      type="button"
      className="tj-input-clear-btn"
      aria-label="Clear"
      onMouseDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onClick={(event) => {
        event.stopPropagation();
        onClear?.();
      }}
      style={{
        position: 'absolute',
        right: clearButtonRight,
        top: clearButtonTop,
        transform: clearButtonTransform,
        zIndex: 3,
      }}
    >
      <IconX size={16} color="var(--borders-strong)" className="cursor-pointer clear-indicator" />
    </button>
  ) : null;

  return (
    <>
      <div
        className={`text-input scrollbar-container d-flex ${
          defaultAlignment === 'top' &&
          ((width != 0 && label?.length != 0) || (auto && width == 0 && label && label?.length != 0))
            ? 'flex-column'
            : ''
        } ${direction === 'right' && defaultAlignment === 'side' ? 'flex-row-reverse' : ''}
        ${direction === 'right' && defaultAlignment === 'top' ? 'text-right' : ''}
        ${visibility || 'invisible'}`}
        style={{
          position: 'relative',
          whiteSpace: 'nowrap',
          width: '100%',
          height: '100%',
        }}
      >
        <Label
          label={label}
          width={width}
          labelRef={labelRef}
          darkMode={darkMode}
          color={color}
          defaultAlignment={defaultAlignment}
          direction={direction}
          auto={auto}
          isMandatory={isMandatory}
          _width={_width}
          labelWidth={labelWidth}
          top={inputType === 'textarea' && defaultAlignment === 'side' && '9px'}
          widthType={widthType}
          inputId={`component-${id}`}
          fontSize={labelFontSizeValue}
          classes={{
            labelContainer: cn({
              'tw-self-center': inputType !== 'textarea' && defaultAlignment !== 'top',
              'tw-flex-shrink-0': defaultAlignment === 'top',
            }),
          }}
          dataCy={`${String(dataCy).toLowerCase()}`}
        />

        <div
          data-cy={`${String(dataCy).toLowerCase()}-actionable-section`}
          className={cn(
            'tw-px-2.5 tw-py-2 tw-border tw-border-solid tw-flex tw-items-center tw-gap-1.5 tj-text-input-widget-container',
            // The error border is an inline style, which the container's hover rule overrides
            // with `!important`. This flag opts the field out of that rule so a revealed error
            // survives the pointer passing over it.
            { 'tj-input-has-error': !isValid && showValidationError },
            { 'tj-input-readonly': isReadOnly },
            classes?.inputContainer
          )}
          style={{
            borderRadius: themedRadius(borderRadiusStyle, borderRadius),
            borderColor:
              !isValid && showValidationError
                ? 'var(--cc-error-systemStatus)'
                : isFocused && !isReadOnly
                  ? accentColor != '4368E3'
                    ? accentColor
                    : 'var(--primary-accent-strong)'
                  : borderColor != '#CCD1D5'
                    ? borderColor
                    : disable || loading
                      ? '1px solid var(--borders-disabled-on-white)'
                      : 'var(--borders-default)',
            '--tblr-input-border-color-darker': getModifiedColor(borderColor, 8),
            backgroundColor:
              backgroundColor != '#fff'
                ? backgroundColor
                : disable || loading
                  ? darkMode
                    ? 'var(--surfaces-app-bg-default)'
                    : 'var(--surfaces-surface-03)'
                  : 'var(--surfaces-surface-01)',
            boxShadow: themedShadow(boxShadowStyle, boxShadow),
            ...(isDynamicHeightEnabled && { minHeight: `${height}px` }),
            ...(defaultAlignment === 'top' &&
              label?.length != 0 && {
                height: `calc(100% - ${getLabelHeight(labelFontSize)}px - ${
                  padding === 'default' ? BOX_PADDING * 2 : 0
                }px)`,
                flex: 1,
              }),
            ...getWidthTypeOfComponentStyles(widthType, width, auto, alignment),
          }}
        >
          {showLeftIcon && (
            <TablerIcon
              iconName={icon}
              data-cy={`${String(dataCy).toLowerCase()}-icon`}
              className={cn('tw-shrink-0', classes?.leftIcon)}
              style={{
                width: '16px',
                height: '16px',
                color: computedIconColor,
                zIndex: 3,
                ...(inputType === 'textarea' && { alignSelf: 'start' }),
              }}
              stroke={2}
            />
          )}

          <RenderInput
            inputType={inputType}
            data-cy={`${String(dataCy).toLowerCase()}-input`}
            ref={inputRef}
            type={inputType}
            className={cn(
              `tj-text-input-widget ${!isValid && showValidationError ? 'is-invalid' : ''} validation-without-icon`,
              classes?.input
            )}
            value={value}
            onChange={handleChange}
            onBlur={handleBlur}
            onFocus={handleFocus}
            onKeyUp={handleKeyUp}
            placeholder={placeholder}
            style={finalStyles}
            {...additionalInputProps}
            id={`component-${id}`}
            disabled={disable || loading}
            aria-disabled={disable || loading}
            readOnly={isReadOnly}
            aria-readonly={isReadOnly}
            aria-busy={loading}
            aria-required={isMandatory}
            aria-hidden={!visibility}
            aria-invalid={!isValid && showValidationError}
            aria-label={!auto && labelWidth == 0 && label?.length != 0 ? label : undefined}
          />
          {clearButton}
          {loading ? <Loader classes={classes} style={loaderStyle} absolute={false} width="16" /> : rightIcon}
        </div>
      </div>

      {showValidationError && visibility && (
        <div
          data-cy={`${String(componentName).toLowerCase()}-invalid-feedback`}
          style={{
            color: errTextColor !== '#D72D39' ? errTextColor : 'var(--status-error-strong)',
            textAlign: direction == 'left' && 'end',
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
