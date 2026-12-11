import React from 'react';
import { components } from 'react-select';
import TablerIcon from '@/_ui/Icon/TablerIcon';
import './dropdownV2.scss';

const { ValueContainer, SingleValue, Placeholder } = components;

const CustomValueContainer = ({ children, ...props }) => {
  const selectProps = props.selectProps;
  const shouldOverridePlaceholderTextColor =
    typeof selectProps?.placeholderTextColor === 'string' &&
    selectProps.placeholderTextColor.length > 0 &&
    selectProps.placeholderTextColor !== 'var(--cc-placeholder-text)';
  const shouldUsePlaceholderTextColorForIcon =
    shouldOverridePlaceholderTextColor &&
    (!selectProps?.iconColor ||
      selectProps.iconColor === 'var(--cc-default-icon)' ||
      selectProps.iconColor === '#CFD3D859');
  const computedIconColor = shouldUsePlaceholderTextColorForIcon
    ? selectProps?.placeholderTextColor
    : selectProps?.iconColor;

  return (
    <ValueContainer {...props}>
      <div className="d-inline-flex">
        {selectProps?.doShowIcon && (
          <div>
            <TablerIcon
              iconName={selectProps?.icon}
              style={{
                width: '16px',
                height: '16px',
                color: computedIconColor,
                marginRight: '2px',
                marginBottom: '2px',
              }}
            />
          </div>
        )}
        <span
          className="d-flex"
          {...props}
          // react-select cancels mousedown on its control, which blocks selecting the value's text. A read-only
          // Dropdown in the Viewer keeps the press here so the text can be selected and copied. The editor keeps
          // the press propagating, so a click still selects the widget on the canvas.
          onMouseDown={selectProps?.allowValueTextSelection ? (event) => event.stopPropagation() : undefined}
        >
          {React.Children.map(children, (child) => {
            return child ? (
              child
            ) : props.hasValue ? (
              <SingleValue {...props} {...selectProps}>
                {selectProps?.getOptionLabel(props?.getValue()[0])}
              </SingleValue>
            ) : (
              <Placeholder {...props} key="placeholder" {...selectProps} data={props.getValue()}>
                {selectProps.placeholder}
              </Placeholder>
            );
          })}
        </span>
      </div>
    </ValueContainer>
  );
};

export default CustomValueContainer;
