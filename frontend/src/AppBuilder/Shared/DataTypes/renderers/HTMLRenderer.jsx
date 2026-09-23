import React, { useState, useEffect, useRef } from 'react';
import OverlayTrigger from 'react-bootstrap/OverlayTrigger';
import { determineJustifyContentValue } from '@/_helpers/utils';
import DOMPurify from 'dompurify';

/**
 * HTMLRenderer - Pure HTML value renderer with editing support
 *
 * Renders HTML content with optional editing, validation, and overlay for overflow.
 *
 * @param {Object} props
 * @param {string} props.value - The HTML value to render
 * @param {boolean} props.isEditable - Whether the value can be edited
 * @param {Function} props.onChange - Callback when value changes
 * @param {string} props.textColor - Text color
 * @param {string} props.horizontalAlignment - Horizontal alignment
 * @param {Function} [props.overlayContainer] - Returns the element the overflow overlay is portaled into (default: body)
 * @param {number} props.containerWidth - Container width for overlay
 * @param {boolean} props.darkMode - Whether dark mode is enabled
 * @param {string} props.maxHeight - Max height CSS value
 */
export const HTMLRenderer = ({
  value = '',
  isEditable = false,
  onChange,
  textColor,
  horizontalAlignment = 'left',
  containerWidth,
  darkMode = false,
  maxHeight,
  isEditing,
  setIsEditing,
  id,
  overlayContainer,
}) => {
  const ref = useRef(null);
  const [hovered, setHovered] = useState(false);

  const cellStyles = {
    color: textColor ?? 'inherit',
  };

  const getCellValue = (val) => {
    let transformedValue = val;
    if (typeof val !== 'string') {
      try {
        transformedValue = String(val);
      } catch (e) {
        transformedValue = '';
      }
    }
    return DOMPurify.sanitize(transformedValue.trim());
  };

  const getOverlay = () => {
    return (
      <div
        className={`overlay-cell-table ${darkMode && 'dark-theme'}`}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        style={{ color: 'var(--cc-primary-text)' }}
      >
        <span
          style={{
            width: `${containerWidth}px`,
            whiteSpace: 'pre-wrap',
          }}
          className="html-cell"
          dangerouslySetInnerHTML={{ __html: getCellValue(value) }}
        />
      </div>
    );
  };

  const handleChange = (e) => {
    if (value !== e.target.textContent) {
      onChange?.(e.target.textContent);
    }
  };

  const renderEditable = () => {
    return (
      <div
        id={id}
        ref={ref}
        contentEditable={'true'}
        className={`h-100 text-container long-text-input d-flex${
          darkMode ? ' textarea-dark-theme' : ''
        } justify-content-${determineJustifyContentValue(horizontalAlignment)}`}
        style={{
          color: textColor || 'inherit',
          outline: 'none',
          border: 'none',
          background: 'inherit',
          position: 'relative',
          height: '100%',
          flexDirection: 'column',
        }}
        readOnly={!isEditable}
        onBlur={(e) => {
          setIsEditing(false);
          handleChange(e);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            ref.current.blur();
            handleChange(e);
          }
        }}
        onFocus={(e) => {
          setIsEditing(true);
          e.stopPropagation();
        }}
      >
        {isEditing ? (
          value
        ) : (
          <span className="html-cell h-100" dangerouslySetInnerHTML={{ __html: getCellValue(value) }} />
        )}
      </div>
    );
  };

  const _showOverlay =
    ref?.current &&
    (ref?.current?.clientWidth < ref?.current?.children[0]?.offsetWidth ||
      ref?.current?.clientHeight < ref?.current?.children[0]?.offsetHeight);

  return (
    <OverlayTrigger
      placement="bottom"
      overlay={_showOverlay ? getOverlay() : <div></div>}
      trigger={_showOverlay && ['hover', 'focus']}
      rootClose={true}
      container={overlayContainer}
      show={_showOverlay && hovered && !isEditing}
    >
      {!isEditable ? (
        <div
          className={`d-flex align-items-center h-100 w-100 justify-content-${determineJustifyContentValue(
            horizontalAlignment
          )}`}
          style={cellStyles}
          onMouseMove={() => {
            if (!hovered) setHovered(true);
          }}
          onMouseLeave={() => {
            setHovered(false);
          }}
          ref={ref}
        >
          <span
            style={{
              maxHeight: maxHeight,
              whiteSpace: 'pre-wrap',
            }}
            className="html-cell"
            dangerouslySetInnerHTML={{ __html: getCellValue(value) }}
          />
        </div>
      ) : (
        <div className="h-100 d-flex flex-column justify-content-center position-relative">
          <div
            onMouseMove={() => {
              if (!hovered) setHovered(true);
            }}
            onMouseLeave={() => setHovered(false)}
            className={`${isEditing ? 'h-100 content-editing' : ''} h-100`}
            style={{
              maxHeight: maxHeight,
              whiteSpace: 'pre-wrap',
            }}
          >
            {renderEditable()}
          </div>
        </div>
      )}
    </OverlayTrigger>
  );
};

export default HTMLRenderer;
