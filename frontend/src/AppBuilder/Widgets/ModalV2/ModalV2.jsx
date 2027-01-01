import React, { useRef, useState, useEffect, useMemo } from 'react';
import useStore from '@/AppBuilder/_stores/store';
import { shallow } from 'zustand/shallow';
import { useExposeState } from '@/AppBuilder/Widgets/ModalV2/hooks/useModalCSA';
import { useResetZIndex } from '@/AppBuilder/Widgets/ModalV2/hooks/useModalZIndex';
import { useModalEventSideEffects } from '@/AppBuilder/Widgets/ModalV2/hooks/useResizeSideEffects';
import { ModalWidget } from '@/AppBuilder/Widgets/ModalV2/Components/Modal';
import { useDynamicHeight } from '@/_hooks/useDynamicHeight';
import {
  getModalBodyHeight,
  getModalHeaderHeight,
  getModalFooterHeight,
} from '@/AppBuilder/Widgets/ModalV2/helpers/utils';
import { createModalStyles } from '@/AppBuilder/Widgets/ModalV2/helpers/stylesFactory';
import { onShowSideEffects, onHideSideEffects } from '@/AppBuilder/Widgets/ModalV2/helpers/sideEffects';
import '@/AppBuilder/Widgets/ModalV2/style.scss';
import { useModuleContext } from '@/AppBuilder/_contexts/ModuleContext';
import TablerIcon from '@/_ui/Icon/TablerIcon';
import { useSubcontainerContext } from '@/AppBuilder/_contexts/SubcontainerContext';
import WidgetTooltip from '@/AppBuilder/AppCanvas/WidgetTooltip';
import { isDynamicHeightActive } from '@/AppBuilder/_stores/dynamicHeight/flags';

// Upper bound on how long open() waits for the enter transition
const OPEN_TIMEOUT_MS = 1000;

const SHEET_SIDES = ['right', 'left', 'top', 'bottom'];

export const ModalV2 = function Modal({
  id,
  component,
  darkMode,
  properties,
  styles,
  setExposedVariable,
  setExposedVariables,
  fireEvent,
  dataCy,
  height,
  currentMode,
  currentLayout,
  componentCount,
  subContainerIndex,
  componentType,
  tooltipProps,
}) {
  const { moduleId } = useModuleContext();
  const { contextPath } = useSubcontainerContext();
  const [showModal, setShowModal] = useState(false);
  const {
    closeOnClickingOutside = false,
    hideOnEsc,
    hideCloseButton,
    hideTitleBar,
    useDefaultButton,
    triggerButtonLabel,
    modalHeight,
    showHeader,
    showFooter,
    headerHeight,
    footerHeight,
    dynamicHeight,
  } = properties;
  const {
    iconColor,
    direction,
    iconVisibility,
    headerBackgroundColor,
    footerBackgroundColor,
    bodyBackgroundColor,
    triggerButtonBackgroundColor: rawTriggerButtonBackgroundColor,
    triggerButtonHoverBackgroundMode,
    triggerButtonHoverBackgroundColor: rawTriggerButtonHoverBackgroundColor = 'var(--cc-primary-brand)',
    triggerButtonTextColor: rawTriggerButtonTextColor,
    triggerButtonTextSize = 14,
    triggerButtonFontWeight,
    triggerButtonContentAlignment,
    boxShadow,
    headerDividerColor,
    footerDividerColor,
  } = styles;
  // A colour or label bound to a non-text value (a number, `false`, an object) falls back to the definition default
  // rather than crashing the hover-shade maths or rendering an object as a React child. An unset value keeps its old
  // behaviour.
  const textOr = (value, fallback) => (value == null || typeof value === 'string' ? value : fallback);
  const triggerButtonBackgroundColor = textOr(rawTriggerButtonBackgroundColor, 'var(--cc-primary-brand)');
  const triggerButtonHoverBackgroundColor = textOr(rawTriggerButtonHoverBackgroundColor, 'var(--cc-primary-brand)');
  const triggerButtonTextColor = textOr(rawTriggerButtonTextColor, 'var(--cc-surface1-surface)');
  const computedTriggerButtonLabel =
    typeof triggerButtonLabel === 'number'
      ? String(triggerButtonLabel)
      : (textOr(triggerButtonLabel, null) ?? 'Show Modal');
  const normalizedTriggerButtonTextSize = Number(triggerButtonTextSize);
  const computedTriggerButtonFontSize = Number.isFinite(normalizedTriggerButtonTextSize)
    ? normalizedTriggerButtonTextSize
    : 14;
  const computedTriggerButtonLineHeight = computedTriggerButtonFontSize * 1.42;
  const computedTriggerButtonIconSize = computedTriggerButtonLineHeight * 0.8;
  const normalizedTriggerButtonFontWeight = triggerButtonFontWeight === 'medium' ? 500 : triggerButtonFontWeight;
  const computedTriggerButtonFontWeight = normalizedTriggerButtonFontWeight
    ? normalizedTriggerButtonFontWeight
    : normalizedTriggerButtonFontWeight === '0'
      ? 0
      : 'normal';
  const isInitialRender = useRef(true);
  const title = properties.title ?? '';
  const titleAlignment = properties.titleAlignment ?? 'left';
  const size = properties.size ?? 'lg';
  const setSelectedComponentAsModal = useStore((state) => state.setSelectedComponentAsModal, shallow);
  const clearSelectedComponents = useStore((state) => state.clearSelectedComponents, shallow);
  const mode = useStore((state) => state.modeStore.modules[moduleId].currentMode, shallow);
  const isDynamicHeightEnabled = isDynamicHeightActive(dynamicHeight, currentMode);
  const iconName = styles.icon;

  const computedModalBodyHeight = getModalBodyHeight(modalHeight, showHeader, showFooter, headerHeight, footerHeight);
  const headerHeightPx = getModalHeaderHeight(showHeader, headerHeight);
  const footerHeightPx = getModalFooterHeight(showFooter, footerHeight);
  const isFullScreen = properties.size === 'fullscreen';
  // The shadcn pack's Dialog is this widget in the pack's look (Widgets/Shadcn/ShadOverlays.jsx).
  const skin = componentType === 'ShadDialog' ? 'shadcn' : undefined;
  // Kind "sheet" opens against one edge of the window instead of centred: full height on the right or left, full width
  // on the top or bottom. Anything else is a dialog, as every modal was before.
  const sheetSide =
    properties.variant === 'sheet' ? (SHEET_SIDES.includes(properties.side) ? properties.side : 'right') : undefined;
  const computedCanvasHeight = isFullScreen
    ? `calc(100vh - 48px - 40px - ${headerHeightPx} - ${footerHeightPx})`
    : computedModalBodyHeight;

  // open() resolves once the modal has finished entering, so `await open()` is followed by mounted children.
  // It resolves to true if the modal opened, or false if it was closed or unmounted before it finished opening.
  const pendingOpensRef = useRef([]);
  const hasEnteredRef = useRef(false);

  const settleOpens = (opens, opened) => {
    if (!opens.length) return;
    try {
      useStore.getState().flushImplicitBatchEntries();
    } finally {
      // The entries are already removed, so they must settle here even if the flush throws
      opens.forEach(({ resolve, timer }) => {
        clearTimeout(timer);
        resolve(opened);
      });
    }
  };

  const resolvePendingOpens = (opened) => {
    const pending = pendingOpensRef.current;
    pendingOpensRef.current = [];
    settleOpens(pending, opened);
  };

  // Resolves only this open, so an earlier open's timeout can't resolve a later one early
  const resolveOpen = (open) => {
    if (!pendingOpensRef.current.includes(open)) return;
    pendingOpensRef.current = pendingOpensRef.current.filter((pending) => pending !== open);
    // Timed out while still entering: the modal is on its way open, so report it as opened
    settleOpens([open], true);
  };

  const onModalEntered = () => {
    hasEnteredRef.current = true;
    resolvePendingOpens(true);
  };

  function hideModal() {
    hasEnteredRef.current = false;
    fireEvent('onClose');
    setExposedVariable('show', false);
    setShowModal(false);
    resolvePendingOpens(false);
  }

  function openModal() {
    const opened = new Promise((resolve) => {
      const open = { resolve };
      // Never block the caller if the modal doesn't finish entering
      open.timer = setTimeout(() => resolveOpen(open), OPEN_TIMEOUT_MS);
      pendingOpensRef.current.push(open);
    });
    setExposedVariable('show', true);
    if (hasEnteredRef.current) {
      resolvePendingOpens(true);
    } else {
      setShowModal(true);
    }
    return opened;
  }

  const onShowModal = () => {
    setSelectedComponentAsModal(id);
    return openModal();
  };

  const onHideModal = () => {
    hideModal();
    clearSelectedComponents();
  };

  const showModalRef = useRef(false);
  useEffect(() => {
    showModalRef.current = showModal;
  }, [showModal]);

  useEffect(() => {
    if (isInitialRender.current) {
      isInitialRender.current = false;
      return;
    }

    if (showModal) {
      onShowSideEffects(id);
    } else {
      onHideSideEffects(id);
    }

    const inputRef = document?.getElementsByClassName('tj-text-input-widget')?.[0];
    inputRef?.blur();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showModal]);

  // If modal is unmounted while open (e.g. parent page switches via an action
  // fired from inside the modal), onHide never runs and canvas-content keeps
  // the inline `overflow: hidden !important` set by onShowSideEffects, leaving
  // the next page unscrollable.
  useEffect(() => {
    return () => {
      resolvePendingOpens(false);
      if (showModalRef.current) {
        onHideSideEffects(id);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // When modal is active, prevent drop event on backdrop (else widgets droppped will get added to canvas)
    const preventBackdropDrop = (e) => {
      if (e.target.className === 'fade modal show') {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    document.addEventListener('drop', preventBackdropDrop);
    return () => {
      document.removeEventListener('drop', preventBackdropDrop);
    };
  }, []);

  const { controlBoxRef } = useResetZIndex({ showModal, id, mode });
  const { isDisabledTrigger, isDisabledModal, isVisible, isLoading } = useExposeState({
    loadingState: properties.loadingState,
    visibleState: properties.visibility,
    disabledModalState: properties.disabledModal,
    disabledTriggerState: properties.disabledTrigger,
    setExposedVariables,
    setExposedVariable,
    onHideModal,
    onShowModal,
  });
  // Memoized: this lands in useDynamicHeight's effect deps. A fresh array per
  // render (e.g. inside a Listview row, where Viewer re-renders on every
  // canvasUpdater tick) would refire the effect → scheduleReflow → flushReflows →
  // incrementCanvasUpdater → re-render, freezing the preview in a reflow loop.
  const contextIndices = useMemo(
    () => (contextPath.length > 0 ? contextPath.map((segment) => segment.index) : subContainerIndex),
    [contextPath, subContainerIndex]
  );

  useDynamicHeight({
    isDynamicHeightEnabled,
    id,
    height,
    currentLayout,
    isContainer: true,
    componentCount,
    // Includes footerHeight + showFooter so resizing/toggling the footer
    // also triggers a reflow (configured slot heights feed into the modal's
    // computed body height).
    value: JSON.stringify({ headerHeight, footerHeight, showHeader, showFooter, showModal }),
    visibility: isVisible,
    subContainerIndex: contextIndices,
    componentType,
  });

  const customStyles = createModalStyles({
    height,
    modalHeight,
    computedCanvasHeight,
    bodyBackgroundColor,
    darkMode,
    isDisabledModal,
    headerBackgroundColor,
    headerHeightPx,
    footerBackgroundColor,
    footerHeightPx,
    triggerButtonBackgroundColor,
    triggerButtonHoverBackgroundMode,
    triggerButtonHoverBackgroundColor,
    triggerButtonTextColor,
    isVisible,
    boxShadow,
    headerDividerColor,
    footerDividerColor,
    direction,
    triggerButtonContentAlignment,
  });

  const { modalWidth, parentRef } = useModalEventSideEffects({
    showModal,
    size,
    id,
    onShowSideEffects,
    closeOnClickingOutside,
    onHideModal,
  });

  return (
    <div
      className="d-flex align-items-center"
      data-disabled={isDisabledTrigger}
      data-cy={dataCy}
      style={{
        height: '100%',
      }}
    >
      {useDefaultButton && isVisible && (
        <WidgetTooltip {...tooltipProps} darkMode={darkMode}>
          <button
            type="button"
            disabled={isDisabledTrigger}
            className={`jet-btn btn btn-primary overflow-hidden focus-visible:!tw-outline focus-visible:!tw-outline-2 focus-visible:!tw-outline-interactive-focus-outline focus-visible:tw-outline-offset-2${skin ? ' tj-shad-trigger' : ''}`}
            style={customStyles.buttonStyles}
            onClick={(event) => {
              /**** Start - Logic to reduce the zIndex of modal control box ****/
              controlBoxRef.current = document.querySelector(`.selected-component.sc-${id}`)?.parentElement;
              if (mode === 'edit' && controlBoxRef.current) {
                controlBoxRef.current.classList.add('modal-moveable');
              }
              /**** End - Logic to reduce the zIndex of modal control box ****/

              event.stopPropagation();
              setShowModal(true);
            }}
            data-cy={`${dataCy}-launch-button`}
          >
            {/* To maintain backward compatibility, apply class only if icon is visible */}
            <span
              className={`${iconVisibility && 'tw-max-w-full tw-min-w-0 tw-overflow-hidden'}`}
              style={{
                fontSize: `${computedTriggerButtonFontSize}px`,
                lineHeight: `${computedTriggerButtonLineHeight}px`,
                fontWeight: computedTriggerButtonFontWeight,
              }}
            >
              {computedTriggerButtonLabel}
            </span>
            {iconVisibility && (
              <TablerIcon
                iconName={iconName}
                fallbackIcon="IconHome2"
                style={{
                  width: `${computedTriggerButtonIconSize}px`,
                  height: `${computedTriggerButtonIconSize}px`,
                  color: iconColor,
                }}
                className="tw-flex-shrink-0"
                stroke={1.5}
              />
            )}
          </button>
        </WidgetTooltip>
      )}

      <ModalWidget
        show={showModal}
        contentClassName="modal-component"
        container={() =>
          document.getElementsByClassName('tj-canvas-area')?.[0] || document.getElementsByClassName('real-canvas')?.[0]
        }
        size={size}
        keyboard={true}
        // Keep react-bootstrap's focus trap OFF: it continuously yanks focus back
        // into the modal, which breaks Radix overlays (PopoverMenu/Select) that
        // portal outside the modal DOM. A WAI-ARIA focus trap needs a Radix-safe
        // boundary-Tab approach instead — deferred, tracked in #5307.
        enforceFocus={false}
        restoreFocus={false}
        animation={false}
        onShow={() => {
          // Not onShowModal(): that would register a second pending open for the same show
          setSelectedComponentAsModal(id);
          setExposedVariable('show', true);
          fireEvent('onOpen');
        }}
        onHide={() => {
          onHideModal();
        }}
        // onEscapeKeyDown is handled inside ModalWidget (Components/Modal.jsx),
        // where it sits directly on BootstrapModal — passing it here is overridden
        // by that inner handler (see #5308).
        id="modal-container"
        component-id={id}
        backdrop={'static'}
        scrollable={isFullScreen}
        modalProps={{
          customStyles,
          parentRef,
          id,
          moduleId,
          title,
          titleAlignment,
          hideTitleBar,
          hideCloseButton,
          onHideModal,
          onModalEntered,
          component,
          hideOnEsc,
          modalHeight,
          isLoading,
          isDisabled: isDisabledModal,
          showConfigHandler: mode === 'edit',
          fullscreen: isFullScreen,
          showHeader,
          showFooter,
          headerHeight: headerHeightPx,
          footerHeight: footerHeightPx,
          modalBodyHeight: computedCanvasHeight,
          modalWidth,
          onSelectModal: setSelectedComponentAsModal,
          isFullScreen,
          darkMode,
          subContainerIndex: contextIndices,
          isDynamicHeightEnabled,
          skin,
          sheetSide,
        }}
      />
    </div>
  );
};
