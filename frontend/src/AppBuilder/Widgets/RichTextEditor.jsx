/* eslint-disable react-hooks/exhaustive-deps */
import React, { useEffect, useRef, useState } from 'react';
import 'draft-js/dist/Draft.css';
import { DraftEditor } from './DraftEditor';
import { useDynamicHeight } from '@/_hooks/useDynamicHeight';
import { useFormClear } from '@/AppBuilder/Widgets/Form/FormSignalContext';
import { themedRadius, themedShadow } from '@/AppBuilder/_helpers/themeStyles';

export default function RichTextEditor({
  id,
  width,
  height,
  properties,
  styles,
  setExposedVariable,
  setExposedVariables,
  dataCy,
  currentLayout,
  currentMode,
  subContainerIndex,
  componentType,
}) {
  const isInitialRender = useRef(true);
  const { boxShadow, boxShadowStyle, borderRadius, borderRadiusStyle } = styles;
  // visibility/disabledState live in properties (Additional Actions). The old styles place is dropped on load
  // (MOVED_COMPONENT_KEYS), so it is never read here.
  const visibility = properties.visibility ?? true;
  const disabledState = properties.disabledState ?? false;
  const placeholder = properties.placeholder;
  const defaultValue = properties?.defaultValue ?? '';
  const isDynamicHeightEnabled = properties.dynamicHeight && currentMode === 'view';
  const [currentValue, setCurrentValue] = useState(defaultValue);

  const [isDisabled, setIsDisabled] = useState(disabledState);
  const [isVisible, setIsVisible] = useState(visibility);
  const [isLoading, setIsLoading] = useState(properties?.loadingState);

  useDynamicHeight({
    isDynamicHeightEnabled,
    id: id,
    height,
    value: currentValue,
    currentLayout,
    width,
    visibility: isVisible,
    subContainerIndex,
    componentType,
  });

  useEffect(() => {
    if (isDisabled !== disabledState) setIsDisabled(disabledState);
    if (isVisible !== visibility) setIsVisible(visibility);
    if (isLoading !== properties.loadingState) setIsLoading(properties.loadingState);
  }, [properties.loadingState, visibility, disabledState]);

  useEffect(() => {
    if (isInitialRender.current) return;
    setExposedVariable('isDisabled', disabledState);
  }, [disabledState]);

  useEffect(() => {
    if (isInitialRender.current) return;
    setExposedVariable('isVisible', visibility);
  }, [visibility]);

  useEffect(() => {
    if (isInitialRender.current) return;
    setExposedVariable('isLoading', isLoading);
  }, [isLoading]);

  const clearCount = useFormClear();

  function handleChange(html) {
    setExposedVariable('value', html);
    setCurrentValue(html);
  }

  return (
    <div
      data-disabled={isDisabled}
      style={{
        height: isDynamicHeightEnabled ? '100%' : `${height}px`,
        ...(isDynamicHeightEnabled && { minHeight: `${height}px` }),
        display: isVisible ? '' : 'none',
        boxShadow: themedShadow(boxShadowStyle, boxShadow),
        // The editor's bordered box (DraftEditor's RichEditor-root) inherits these corners.
        borderRadius: themedRadius(borderRadiusStyle, borderRadius ? parseFloat(borderRadius) : 0),
      }}
      data-cy={dataCy}
      className="scrollbar-container"
      component-id={id}
      aria-label="Text Editor"
      aria-hidden={!visibility}
      aria-disabled={isDisabled}
      aria-busy={isLoading}
    >
      <DraftEditor
        isInitialRender={isInitialRender}
        handleChange={handleChange}
        height={height}
        width={width}
        placeholder={placeholder}
        defaultValue={defaultValue}
        clearCount={clearCount}
        isLoading={isLoading}
        isVisible={visibility}
        isDisabled={disabledState}
        setExposedVariable={setExposedVariable}
        setExposedVariables={setExposedVariables}
        setIsDisabled={setIsDisabled}
        setIsVisible={setIsVisible}
        setIsLoading={setIsLoading}
        isDynamicHeightEnabled={isDynamicHeightEnabled}
        isCanvasEditMode={currentMode === 'edit'}
      ></DraftEditor>
    </div>
  );
}
