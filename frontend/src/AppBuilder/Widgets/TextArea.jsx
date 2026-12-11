import { isContentSized } from '@/AppBuilder/_helpers/dynamicHeightPolicy';
import React, { useLayoutEffect, useCallback } from 'react';
import { BaseInput } from './BaseComponents/BaseInput';
import { useInput } from './BaseComponents/hooks/useInput';
import { useDynamicHeight } from '@/_hooks/useDynamicHeight';
import { useHeightObserver } from '@/_hooks/useHeightObserver';
import { roundUpToGridRow } from '@/AppBuilder/_stores/dynamicHeight/gridRowFill';

export const TextArea = (props) => {
  const inputLogic = useInput({ ...props, supportsReadOnly: true });
  const { properties, height, width, id, currentLayout, subContainerIndex, componentType } = props;
  const { inputRef, value } = inputLogic;
  const isDynamicHeightEnabled = isContentSized(properties.dynamicHeight);

  const heightChangeValue = useHeightObserver(inputRef, isDynamicHeightEnabled);
  const resizeTextArea = useCallback(() => {
    if (!inputRef.current) return;
    if (!isDynamicHeightEnabled) {
      inputRef.current.style.height = '100%';
      return;
    }
    const field = inputRef.current;
    field.style.height = 'auto';
    // Subtract the input container's padding + border so the outer wrapper
    // matches the authored widget height when content fits. Without this,
    // wrapper = textarea + container padding/border, making dynamic-height
    // textareas visibly taller than non-dynamic ones.
    const container = field.parentElement;
    const cs = container ? window.getComputedStyle(container) : null;
    const px = (value) => parseFloat(value) || 0;
    const containerPaddingAndBorder = cs
      ? px(cs.paddingTop) + px(cs.paddingBottom) + px(cs.borderTopWidth) + px(cs.borderBottomWidth)
      : 0;
    const authoredHeight = Math.max(height - containerPaddingAndBorder, 0);
    const contentHeight = Math.max(authoredHeight, field.scrollHeight);
    field.style.height = `${contentHeight}px`;

    // Dynamic height draws a widget in whole grid rows, and would show what is left of the row as a gap under the
    // field's border. So the field takes it: it grows until the whole widget (label, padding, message) ends on a row
    // (TextArea-DYN-003). The space around the field is measured now, with the field at its content height; at
    // `auto`, a side label's column can decide the box's height and that space would read too big.
    const box = field.closest('.canvas-component');
    const boxHeight = box?.offsetHeight ?? 0;
    const around = boxHeight - field.offsetHeight;
    if (boxHeight > 1 && around >= 0) field.style.height = `${roundUpToGridRow(contentHeight + around) - around}px`;
  }, [inputRef?.current, height, isDynamicHeightEnabled]);

  useLayoutEffect(() => {
    resizeTextArea();
  }, [width, height, isDynamicHeightEnabled, properties.placeholder, value, heightChangeValue]);

  useDynamicHeight({
    isDynamicHeightEnabled,
    id,
    height,
    value: heightChangeValue,
    currentLayout,
    width,
    visibility: inputLogic.visibility,
    subContainerIndex,
    componentType,
  });

  return (
    <BaseInput
      {...props}
      {...inputLogic}
      isDynamicHeightEnabled={isDynamicHeightEnabled}
      inputType="textarea"
      classes={{ leftIcon: 'tw-mt-0.5', loaderContainer: 'tw-mt-0.5' }}
    />
  );
};
