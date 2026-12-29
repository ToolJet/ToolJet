import React, { useMemo, useCallback, useRef } from 'react';
import tinycolor from 'tinycolor2';
import Loader from '@/ToolJetUI/Loader/Loader';
import { IconX } from '@tabler/icons-react';
import { Button } from '@/components/ui/Button/Button';
import TablerIcon from '@/_ui/Icon/TablerIcon';
import { useFilePicker } from '@/AppBuilder/Widgets/FilePicker/hooks/useFilePicker';
import { getModifiedColor, getCssVarValue } from '@/AppBuilder/Widgets/utils';
import clsx from 'clsx';
import { generateCypressDataCy } from '@/modules/common/helpers/cypressHelpers';

// Alpha applied to the configured background to render the disabled state. Fading (rather than
// lightening/darkening) keeps the chosen hue and reads as disabled on both light and dark surfaces.
const DISABLED_BG_ALPHA = 0.4;

const fontWeightClass = {
  normal: 'tw-font-normal',
  medium: 'tw-font-medium',
  bold: 'tw-font-bold',
};

const justifyClass = {
  left: 'tw-justify-start',
  center: 'tw-justify-center',
  right: 'tw-justify-end',
};

const FileButton = (props) => {
  const {
    height,
    properties,
    styles,
    fireEvent,
    setExposedVariable,
    setExposedVariables,
    darkMode,
    validation = {},
    dataCy,
    id,
  } = props;
  const cyBase = generateCypressDataCy(dataCy);
  const browseButtonRef = useRef(null);

  const {
    labelSize = 14,
    labelWeight = 'medium',
    labelColor = 'var(--cc-surface1-surface)',
    icon = 'IconHome2',
    iconVisibility,
    iconColor = 'var(--cc-surface1-surface)',
    iconDirection = 'left',
    loaderColor = 'var(--cc-surface1-surface)',
    contentAlignment = 'center',
    buttonType = 'solid',
    backgroundColor = 'var(--cc-primary-brand)',
    hoverBackgroundColor = 'auto',
    accentColor = 'var(--cc-surface1-surface)',
    errTextColor = 'var(--cc-error-systemStatus)',
    borderRadius = 6,
    boxShadow = '0px 0px 0px 0px #00000040',
    padding = 'default',
  } = styles;

  const buttonText = properties.buttonText ?? 'Upload file';
  const enableClearSelection = properties.enableClearSelection ?? false;
  const isMandatory = validation?.enableValidation ?? false;

  const DEFAULT_SURFACE_COLOR = 'var(--cc-surface1-surface)';

  const computedLabelColor =
    DEFAULT_SURFACE_COLOR === labelColor
      ? buttonType === 'solid'
        ? labelColor
        : 'var(--cc-primary-text)'
      : labelColor;

  // Left at its white default, Accent follows the button type like the label does: white on a solid
  // fill, the brand colour on an outline button's transparent background.
  const computedAccentColor =
    DEFAULT_SURFACE_COLOR === accentColor && buttonType !== 'solid' ? 'var(--cc-primary-brand)' : accentColor;

  const computedIconColor =
    DEFAULT_SURFACE_COLOR === iconColor ? (buttonType === 'solid' ? iconColor : 'var(--cc-primary-text)') : iconColor;

  const computedLoaderColor =
    DEFAULT_SURFACE_COLOR === loaderColor
      ? buttonType === 'solid'
        ? loaderColor
        : 'var(--cc-primary-brand)'
      : loaderColor;

  // Mirrors the Button widget's label-driven sizing so the icon scales with labelSize instead of
  // staying fixed while the label grows around it.
  const computedLineHeight = labelSize * 1.42;
  const computedIconSize = computedLineHeight * 0.8;

  const mergedProperties = useMemo(
    () => ({
      ...properties,
      enableDropzone: true,
      enablePicker: true,
    }),
    [properties]
  );

  const wrappedSetExposedVariables = useCallback(
    (variables) => {
      const { file: _file, clearFiles: _clearFiles, setFileName: _setFileName, ...rest } = variables;
      setExposedVariables(rest);
    },
    [setExposedVariables]
  );

  const focusFn = useCallback(() => {
    if (browseButtonRef.current && !browseButtonRef.current.disabled) {
      browseButtonRef.current.focus();
    }
  }, []);

  const blurFn = useCallback(() => {
    if (browseButtonRef.current && document.activeElement === browseButtonRef.current) {
      browseButtonRef.current.blur();
    }
  }, []);

  const {
    getRootProps,
    getInputProps,
    selectedFiles,
    isVisible,
    isLoading,
    disabledState,
    disablePicker,
    clearFiles,
    uiErrorMessage,
    isDragActive,
    isDragAccept,
    isDragReject,
  } = useFilePicker({
    ...props,
    properties: mergedProperties,
    styles,
    validation,
    fireEvent,
    setExposedVariable,
    setExposedVariables: wrappedSetExposedVariables,
    focusFn,
    blurFn,
  });

  // The button keeps the click; its wrapper takes the drag handlers (not the root's onClick, which
  // would open the file dialog a second time as the button's click bubbles up).
  const { onClick: openFilePicker, onDragEnter, onDragOver, onDragLeave, onDrop, ref: dropzoneRef } = getRootProps();
  const inputProps = getInputProps();

  const buttonVariant = buttonType === 'outline' ? 'outline' : 'primary';

  // Derive hover/pressed/disabled from the configured background so they don't fall back to the
  // theme's brand-blue tokens. Hover/pressed mirror the Button widget (getModifiedColor); disabled
  // fades the chosen color.
  const computedHoverBgColor =
    hoverBackgroundColor !== 'auto' ? hoverBackgroundColor : getModifiedColor(backgroundColor, 'hover');
  const computedPressedBgColor = getModifiedColor(backgroundColor, 'active');
  const resolvedBgColor =
    typeof backgroundColor === 'string' && backgroundColor.startsWith('var(')
      ? (getCssVarValue(document.documentElement, backgroundColor) ?? backgroundColor)
      : backgroundColor;
  const computedDisabledBgColor = tinycolor(resolvedBgColor).setAlpha(DISABLED_BG_ALPHA).toRgbString();

  const dragColor = isDragActive ? (isDragReject ? errTextColor : isDragAccept ? computedAccentColor : null) : null;
  // A 1px dashed line 4px inside the button's edge (just outside, the editor's selection box covers it).
  // While a file is over the button: Accent if it would be taken, Error text if not (gone as soon as the
  // file is let go); otherwise Error text while an error shows. The drag state counts only while
  // isDragActive: react-dropzone keeps isDragReject after a rejected pick.
  const feedbackColor = dragColor ?? (uiErrorMessage ? errTextColor : null);

  // Dynamic values that cannot be expressed as static Tailwind classes
  const buttonStyle = {
    borderRadius: `${borderRadius}px`,
    boxShadow,
    ...(buttonType === 'solid' && {
      '--button-primary': backgroundColor,
      '--button-primary-hover': computedHoverBgColor,
      '--button-primary-pressed': computedPressedBgColor,
      '--button-primary-disabled': computedDisabledBgColor,
    }),
    ...(buttonType === 'outline' && {
      background: 'transparent',
      ...(hoverBackgroundColor !== 'auto' && { '--button-outline-hover': hoverBackgroundColor }),
    }),
    ...(feedbackColor && { outline: `1px dashed ${feedbackColor}`, outlineOffset: '-4px' }),
  };

  // RenderWidget always hands us `widgetHeight - 4`, reserving 4px for its own 2px/side wrapper
  // padding — but it zeroes that wrapper padding out when `padding` is 'none', so we grow by the
  // same 4px to still fill the widget's full assigned height.
  const contentHeight = padding === 'none' ? height + 4 : height;

  const selectedSummary = selectedFiles.length === 1 ? selectedFiles[0].name : `${selectedFiles.length} files selected`;

  // disablePicker is true once the selection limit is reached.
  const isPickerDisabled = disabledState || disablePicker;

  if (!isVisible) return null;

  return (
    <div className="fileButton-widget tw-flex tw-flex-col tw-w-full" data-cy={dataCy}>
      <div className="tw-flex tw-items-center" style={{ height: contentHeight, width: '100%' }}>
        <input
          {...inputProps}
          aria-required={isMandatory}
          aria-disabled={isPickerDisabled}
          aria-busy={isLoading}
          aria-labelledby={`${id}-label`}
          data-cy={`${cyBase}-input-field`}
          className="tw-hidden"
        />
        <div
          className="tw-relative tw-w-full tw-h-full"
          ref={dropzoneRef}
          onDragEnter={onDragEnter}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
        >
          <Button
            ref={browseButtonRef}
            variant={buttonVariant}
            size="default"
            className={clsx(
              'tw-flex tw-group tw-w-full tw-h-full tw-items-center tw-gap-1.5',
              'focus:tw-ring-2 focus:tw-ring-[var(--interactive-focus-outline)] focus:tw-ring-offset-2 focus:tw-ring-offset-background',
              justifyClass[contentAlignment] ?? 'tw-justify-start',
              {
                'tw-flex-row-reverse': iconDirection === 'right',
              },
              { 'tw-p-0': padding === 'none' }
            )}
            style={{ ...buttonStyle, cursor: isPickerDisabled ? 'not-allowed' : 'pointer' }}
            // disabled stays tied to disabledState only, not isPickerDisabled: react-dropzone's
            // noClick already blocks the click at the file limit, so we avoid the extra recolor.
            disabled={disabledState}
            aria-disabled={isPickerDisabled}
            onClick={openFilePicker}
            data-cy={`${cyBase}-button`}
          >
            {isLoading ? (
              <div
                className="tw-w-full tw-flex-1 tw-h-full tw-flex tw-items-center tw-justify-center"
                data-cy={`${cyBase}-loader`}
              >
                <Loader color={computedLoaderColor} width="16" />
              </div>
            ) : (
              <>
                {iconVisibility && (
                  <TablerIcon
                    iconName={icon}
                    size={computedIconSize}
                    color={computedIconColor}
                    data-cy={`${cyBase}-icon`}
                  />
                )}
                <span
                  className={clsx(
                    'tw-flex tw-items-center tw-gap-1.5 tw-min-w-0 tw-overflow-hidden',
                    justifyClass[contentAlignment] ?? 'tw-justify-start',
                    { 'tw-pr-6': selectedFiles.length > 0 && enableClearSelection }
                  )}
                >
                  <span
                    id={`${id}-label`}
                    data-cy={`${cyBase}-label`}
                    style={{
                      fontSize: `${labelSize}px`,
                      lineHeight: `${computedLineHeight}px`,
                      color: computedLabelColor,
                    }}
                    className={clsx('tw-truncate', fontWeightClass[labelWeight] ?? 'tw-font-medium')}
                  >
                    {selectedFiles.length === 0 ? buttonText : selectedSummary}
                    {isMandatory && (
                      <span style={{ color: 'var(--cc-error-systemStatus)' }} data-cy={`${cyBase}-mandatory-indicator`}>
                        *
                      </span>
                    )}
                  </span>
                </span>
              </>
            )}
          </Button>
          {/* Sibling of the browse Button, not nested inside it, so its disabled state doesn't cascade here. */}
          {!isLoading && selectedFiles.length > 0 && enableClearSelection && (
            <Button
              variant="ghost"
              iconOnly
              size="small"
              disabled={disabledState}
              className="tw-shrink-0"
              style={{ position: 'absolute', top: '50%', right: '8px', transform: 'translateY(-50%)' }}
              data-cy={`${cyBase}-clear-button`}
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                clearFiles();
              }}
            >
              <IconX width={16} className="tw-cursor-pointer" color={computedLabelColor} />
            </Button>
          )}
        </div>
      </div>
      {uiErrorMessage && (
        <div
          className="tw-text-[11px] tw-font-normal tw-leading-4 tw-mt-0.5"
          style={{ color: errTextColor }}
          data-cy={`${cyBase}-invalid-feedback`}
        >
          {uiErrorMessage}
        </div>
      )}
    </div>
  );
};

export default FileButton;
