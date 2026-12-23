/* eslint-disable import/no-unresolved */
import React, { useRef, useEffect, useState } from 'react';
import LazyLoad, { forceCheck } from 'react-lazyload';
import { TransformWrapper, TransformComponent } from 'react-zoom-pan-pinch';
import Loader from '@/ToolJetUI/Loader/Loader';
import { useDynamicHeight } from '@/_hooks/useDynamicHeight';
import { useHeightObserver } from '@/_hooks/useHeightObserver';
import BrokenImage from '@/AppBuilder/Widgets/Image/icons/broken-image.svg';
import ZoomInImage from '@/AppBuilder/Widgets/Image/icons/zoomin-image.svg';
import ZoomOutImage from '@/AppBuilder/Widgets/Image/icons/zoomout-image.svg';
import RotateImage from '@/AppBuilder/Widgets/Image/icons/rotate-image.svg';
import './image.scss';
import { themedRadius, themedShadow } from '@/AppBuilder/_helpers/themeStyles';

export default function Image({
  setExposedVariable,
  setExposedVariables,
  componentName,
  height,
  properties,
  styles,
  fireEvent,
  width,
  parentId = null,
  dataCy,
  id,
  currentLayout,
  currentMode,
  subContainerIndex,
  componentType,
}) {
  const { imageFormat, source, jsSchema, alternativeText, zoomButtons, rotateButton, loadingState, disabledState } =
    properties;
  const {
    imageFit,
    borderType,
    backgroundColor,
    padding,
    customPadding,
    boxShadow: savedBoxShadow,
    boxShadowStyle,
    borderRadius,
    borderRadiusStyle,
    borderColor,
    alignment,
  } = styles;
  // The theme shadow (or this widget's own) as CSS.
  const boxShadow = themedShadow(boxShadowStyle, savedBoxShadow);

  const isInitialRender = useRef(true);

  const computeUrl = () => {
    return imageFormat === 'imageUrl' ? source : `data:${jsSchema?.type};base64,${jsSchema?.base64Data}`;
  };

  const [sourceURL, setSourceURL] = useState(computeUrl());
  const [visibility, setVisibility] = useState(properties.visibility);
  const [isLoading, setIsLoading] = useState(loadingState);
  const [isDisabled, setIsDisabled] = useState(disabledState);

  const hasOnClickEvent = false;
  const imageRef = useRef(null);
  const zoomWrapperRef = useRef(null);
  const [imageOffset, setImageOffset] = useState(0);
  const [rotation, setRotation] = useState(0);
  const [zoomReset, setZoomReset] = useState(false);
  const [isError, setIsError] = useState(false);
  const [isZoomEnabled, setIsZoomEnabled] = useState(false);
  const [zoomMode, setZoomMode] = useState('in');
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  // ===== DYNAMIC HEIGHT =====
  // For an image, "dynamic height" means: let the widget take the image's natural
  // aspect-ratio height at the current width (instead of the authored fixed box).
  // We measure the wrapper (imageRef) — it grows once the image loads at its natural
  // size — and reflow siblings. Enabled only in view mode.
  const isDynamicHeightEnabled = properties.dynamicHeight && currentMode === 'view';
  const heightChangeValue = useHeightObserver(imageRef, isDynamicHeightEnabled);

  useDynamicHeight({
    isDynamicHeightEnabled,
    id,
    height,
    value: heightChangeValue,
    currentLayout,
    width,
    visibility,
    subContainerIndex,
    componentType,
  });

  useEffect(() => {
    if (visibility !== properties.visibility) setVisibility(properties.visibility);
    if (isLoading !== loadingState) setIsLoading(loadingState);
    if (isDisabled !== disabledState) setIsDisabled(disabledState);

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [properties.visibility, loadingState, disabledState]);

  useEffect(() => {
    isInitialRender.current = false;
    const url = computeUrl();
    setSourceURL(url);
    setExposedVariable('imageURL', url);
  }, [imageFormat, source, jsSchema]);

  useEffect(() => {
    if (isInitialRender.current) return;
    if (alternativeText === '') {
      setExposedVariable('alternativeText', null);
    } else {
      setExposedVariable('alternativeText', alternativeText);
    }
  }, [alternativeText]);

  useEffect(() => {
    if (isInitialRender.current) return;
    setExposedVariable('isVisible', properties.visibility);
  }, [properties.visibility]);

  useEffect(() => {
    if (isInitialRender.current) return;
    setExposedVariable('isLoading', loadingState);
  }, [loadingState]);

  useEffect(() => {
    if (isInitialRender.current) return;
    setExposedVariable('isDisabled', disabledState);
  }, [disabledState]);

  useEffect(() => {
    if (parentId === null) {
      setImageOffset(computeOffset());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageRef]);

  useEffect(() => {
    setIsError(false);
    setRotation(0);
    setZoomReset(true);
  }, [sourceURL]);

  useEffect(() => {
    forceCheck();
  }, [visibility]);

  useEffect(() => {
    const exposedVariables = {
      imageURL: computeUrl(),
      alternativeText: alternativeText,
      isLoading: loadingState,
      isVisible: properties.visibility,
      isDisabled: disabledState,
      setImageURL: async function (value) {
        setSourceURL(value);
        setExposedVariable('imageURL', value);
      },
      clearImage: async function () {
        setSourceURL('');
        setExposedVariable('imageURL', '');
      },
      setVisibility: async function (value) {
        setExposedVariable('isVisible', !!value);
        setVisibility(!!value);
      },
      setLoading: async function (value) {
        setExposedVariable('isLoading', !!value);
        setIsLoading(!!value);
      },
      setDisable: async function (value) {
        setExposedVariable('isDisabled', !!value);
        setIsDisabled(!!value);
      },
    };
    setExposedVariables(exposedVariables);

    isInitialRender.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function Placeholder() {
    return <div className="skeleton-image" style={{ objectFit: 'contain', height }}></div>;
  }

  function computeOffset() {
    if (imageRef.current) {
      const clientRect = imageRef.current.getBoundingClientRect();
      const layoutHeightWithOffset = clientRect.top + clientRect.height;
      return layoutHeightWithOffset - document.documentElement.clientHeight;
    }
    return 0;
  }

  // A quarter-turn swaps the box's footprint, so a box that isn't square would spill out of the widget.
  // Shrink it by the aspect ratio so the rotated footprint fits. Dynamic height has no fixed box to fit.
  const isQuarterTurn = rotation === 90 || rotation === 270;
  const rotationFitScale =
    isQuarterTurn && !isDynamicHeightEnabled && width > 0 && height > 0 ? Math.min(width / height, height / width) : 1;

  const rotateImage = () => setRotation((prevValue) => (prevValue === 270 ? 0 : prevValue + 90));

  const renderImage = () => (
    <img
      src={sourceURL}
      className={`zoom-image-wrap`}
      aria-hidden={!visibility}
      aria-disabled={disabledState}
      aria-busy={isLoading}
      id={`component-${id}`}
      style={{
        backgroundColor: backgroundColor || (borderType === 'img-thumbnail' ? '#f4f6fa' : ''),
        padding: padding === 'default' ? '0px' : Number.parseInt(customPadding),
        objectFit: imageFit ? imageFit : 'contain',
        cursor: hasOnClickEvent ? 'pointer' : 'inherit',
        pointerEvents: 'auto',
        width,
        height: isDynamicHeightEnabled ? 'auto' : height,
        transform: `rotate(${rotation}deg)${rotationFitScale === 1 ? '' : ` scale(${rotationFitScale})`}`,
        border: '1px solid',
        borderRadius:
          borderType === 'rounded-circle'
            ? '50%'
            : borderType === 'rounded' || borderType === 'img-thumbnail'
              ? '4px'
              : themedRadius(borderRadiusStyle, borderRadius),
        borderColor: borderColor || (borderType === 'img-thumbnail' ? '#e7eaef' : 'transparent'),
        objectPosition: alignment,
      }}
      height={isDynamicHeightEnabled ? undefined : height}
      onClick={() => !isDisabled && fireEvent('onClick')}
      alt={alternativeText}
      width={width}
      onError={() => setIsError(true)}
    />
  );

  const resetZoom = (resetTransform) => {
    setZoomReset(false);
    resetTransform();
  };

  const FallbackState = () => {
    return (
      <div className="broken-url-placeholder" onClick={() => !isDisabled && fireEvent('onClick')}>
        {isLoading && (
          <center>
            <Loader width="16" absolute={false} />
          </center>
        )}
        {!isLoading && (
          <>
            <BrokenImage />
            {alternativeText && <p>{alternativeText}</p>}
          </>
        )}
      </div>
    );
  };

  const ImageControls = (zoomIn, zoomOut) => {
    return (
      <div className="img-control-wrapper">
        <button type="button" className="img-control-btn" onClick={() => zoomIn()} aria-label="Zoom in">
          <ZoomInImage />
        </button>
        <button type="button" className="img-control-btn" onClick={() => zoomOut()} aria-label="Zoom out">
          <ZoomOutImage />
        </button>
        {rotateButton && (
          <button type="button" className="img-control-btn" onClick={rotateImage} aria-label="Rotate image">
            <RotateImage />
          </button>
        )}
      </div>
    );
  };

  const handlePointerDown = (e) => {
    setDragStart({ x: e.clientX, y: e.clientY });
    setIsDragging(false);
  };

  const handlePointerMove = (e) => {
    // If the mouse has moved more than a threshold, it's considered a drag
    if (Math.abs(e.clientX - dragStart.x) > 5 || Math.abs(e.clientY - dragStart.y) > 5) {
      setIsDragging(true);
    }
  };

  const handleZoomMode = ({ state }) => {
    if (state.scale === 8) setZoomMode('out');
    if (state.scale === 1) setZoomMode('in');
  };

  const handleClick = (e, zoomOut, rest) => {
    if (!isDragging) {
      if (!isZoomEnabled) return;
      if (zoomMode === 'out') {
        zoomOut();
      }
      if (zoomMode === 'in') {
        const targetElement = zoomWrapperRef.current.querySelector('.react-transform-component');
        const dblClickEvent = new MouseEvent('dblclick', e);
        targetElement.dispatchEvent(dblClickEvent);
      }
    }
    if (isDragging) setIsDragging(false);
    handleZoomMode(rest);
  };

  const renderImageContainer = () => {
    return (
      <>
        {(isLoading || isError) && FallbackState()}
        {!isLoading && !isError && zoomButtons && (
          <TransformWrapper centerOnInit={true} doubleClick={{ disabled: zoomMode === 'in' ? false : true }}>
            {({ zoomIn, zoomOut, resetTransform, ...rest }) => (
              <>
                {zoomReset && resetZoom(resetTransform)}
                <div
                  ref={zoomWrapperRef}
                  className="transform-component-wrapper"
                  style={{ cursor: isZoomEnabled ? (zoomMode === 'in' ? 'zoom-in' : 'zoom-out') : 'default' }}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onMouseEnter={() => setIsZoomEnabled(true)}
                  onMouseLeave={() => setIsZoomEnabled(false)}
                  onClick={(e) => handleClick(e, zoomOut, rest)}
                >
                  <TransformComponent>{renderImage()}</TransformComponent>
                </div>
                {zoomButtons && ImageControls(zoomIn, zoomOut)}
              </>
            )}
          </TransformWrapper>
        )}
        {!isLoading && !isError && !zoomButtons && (
          <>
            {rotateButton && (
              <div className="img-control-wrapper" style={{ zIndex: 1 }}>
                <button type="button" className="img-control-btn" onClick={rotateImage}>
                  <RotateImage />
                </button>
              </div>
            )}
            {renderImage()}
          </>
        )}
      </>
    );
  };

  return (
    <div
      data-disabled={isDisabled}
      data-cy={`draggable-widget-${String(componentName).toLowerCase()}`}
      style={{
        height: isDynamicHeightEnabled ? 'auto' : height,
        ...(isDynamicHeightEnabled && { minHeight: height, alignItems: 'flex-start' }),
        display: visibility ? 'flex' : 'none',
        boxShadow,
      }}
      ref={imageRef}
      className="image-widget-wrapper"
    >
      {imageRef.current && parentId === null ? (
        <LazyLoad
          offset={imageOffset > 0 ? imageOffset : 0}
          height={height}
          style={{ width: '100%' }}
          placeholder={<Placeholder />}
          debounce={500}
          scrollContainer={'.canvas-content'}
        >
          {renderImageContainer()}
        </LazyLoad>
      ) : (
        imageRef.current && renderImageContainer()
      )}
    </div>
  );
}
