/* eslint-disable import/no-named-as-default */
import React, { useEffect, useRef, useMemo, useCallback, Suspense, lazy } from 'react';
import cx from 'classnames';
import WidgetWrapper from './WidgetWrapper';
import useStore from '@/AppBuilder/_stores/store';
import { shallow } from 'zustand/shallow';
import { useDrop, useDragLayer } from 'react-dnd';
import {
  computeViewerBackgroundColor,
  getSubContainerWidthAfterPadding,
  getSubContainerHeightAfterPadding,
} from './appCanvasUtils';
import {
  NO_OF_GRIDS,
  GRID_HEIGHT,
  HOVER_CLICK_OUTLINE_BORDER,
  PAGE_CANVAS_HEADER_FOOTER_PADDING,
  ROW_SCOPED_WIDGET_TYPES,
} from './appCanvasConstants';
import { useGridStore } from '@/_stores/gridStore';
import NoComponentCanvasContainer from './NoComponentCanvasContainer';
import { useModuleContext } from '@/AppBuilder/_contexts/ModuleContext';
import useSortedComponents from '../_hooks/useSortedComponents';
import { useDropVirtualMoveableGhost } from './Grid/hooks/useDropVirtualMoveableGhost';
import { findNewParentIdFromMousePosition, isPointerOverCanvasArea } from './Grid/gridUtils';
import { computeFlexInsertIndex } from '@/AppBuilder/Widgets/FlexContainer/flexContainer.utils';
import { FlexContainerDropIndicator } from '@/AppBuilder/Widgets/FlexContainer/FlexContainerDropIndicator';
import { usesFlexLayoutV2 } from '@/AppBuilder/_helpers/flexLayoutVersion';

// Lazy load editor-only component to reduce viewer bundle size
const ModuleContainerBlank = lazy(() =>
  import('@/modules/Modules/components').then((m) => ({ default: m.ModuleContainerBlank }))
);

//TODO: Revisit the logic of height (dropRef)

/*
  index - used to identify the subcontainer index
  onOptionChange - used to pass the onOptionChange function to the child components and pass the exposedValues to the parent component
*/
const Container = React.memo(
  ({
    id,
    canvasWidth,
    canvasHeight,
    index = null,
    onOptionChange = null,
    onOptionsChange = null,
    allowContainerSelect = false,
    styles,
    listViewMode = 'list',
    columns,
    darkMode,
    canvasMaxWidth: _canvasMaxWidth,
    componentType,
    appType,
    hasNoScroll = false,
    flexEffectiveDirection,
    flexShouldStack = false,
  }) => {
    const { moduleId, isModuleEditor, isModuleMode } = useModuleContext();
    const realCanvasRef = useRef(null);
    const components = useStore((state) => state.getContainerChildrenMapping(id, moduleId), shallow);
    const setLastCanvasClickPosition = useStore((state) => state.setLastCanvasClickPosition, shallow);
    const isEmbeddedModule = appType === 'module' && isModuleMode;
    const canvasBgColor = useStore(
      (state) => (id === 'canvas' ? state.getCanvasBackgroundColor('canvas', darkMode) : ''),
      shallow
    );
    const currentMode = useStore((state) => state.modeStore.modules[moduleId].currentMode, shallow);
    const currentLayout = useStore((state) => state.currentLayout, shallow);
    const isMobileMainCanvas = currentLayout === 'mobile' && id === 'canvas';
    const setFocusedParentId = useStore((state) => state.setFocusedParentId, shallow);
    const isWidgetInSubContainerDragging = useStore(
      (state) => state.containerChildrenMapping?.[id]?.includes(state?.draggingComponentId),
      shallow
    );
    const isFlexContainer = componentType === 'FlexContainer';
    const setCurrentDragCanvasId = useGridStore((state) => state.actions.setCurrentDragCanvasId);
    const setIsHoveringRestrictedDropTarget = useGridStore((state) => state.actions.setIsHoveringRestrictedDropTarget);
    const setFlexContainerDropTarget = useStore((state) => state.setFlexContainerDropTarget, shallow);
    const flexDirection = useStore(
      (state) => (isFlexContainer ? (state.getResolvedComponent?.(id)?.properties?.direction ?? 'column') : 'column'),
      shallow
    );
    const flexDirectionForFlex = isFlexContainer ? (flexEffectiveDirection ?? flexDirection) : flexDirection;
    const flexAlignItems = useStore(
      (state) => (isFlexContainer ? state.getResolvedComponent?.(id)?.properties?.alignItems : undefined),
      shallow
    );
    // FlexContainer.jsx wraps a row unless flexWrap is false (the definition defaults it on).
    const flexWraps = useStore(
      (state) => (isFlexContainer ? state.getResolvedComponent?.(id)?.properties?.flexWrap !== false : true),
      shallow
    );
    const flexEqualHeights = useStore(
      (state) => isFlexContainer && !!state.getResolvedComponent?.(id, null, moduleId)?.properties?.equalHeights,
      shallow
    );
    // Read from the definition: the flag is static, and a resolved value inside a list row can be the row array.
    const flexLayoutV2 = useStore(
      (state) =>
        isFlexContainer &&
        usesFlexLayoutV2(state.getComponentDefinition?.(id, moduleId)?.component?.definition?.properties),
      shallow
    );

    function getContainerCanvasWidth() {
      if (canvasWidth !== undefined) {
        if (componentType === 'Listview' && listViewMode == 'grid') return canvasWidth / columns - 2;
        if (id === 'canvas') return canvasWidth;
        return getSubContainerWidthAfterPadding(canvasWidth, componentType, id, realCanvasRef);
      }
      if (componentType === 'canvas-header' || componentType === 'canvas-footer') {
        return realCanvasRef?.current?.offsetWidth - 2 * PAGE_CANVAS_HEADER_FOOTER_PADDING;
      }
      return realCanvasRef?.current?.offsetWidth;
    }

    const containerCanvasWidth = getContainerCanvasWidth();
    const gridWidth = containerCanvasWidth / NO_OF_GRIDS;

    // Initialize ghost moveable hook
    const { activateMoveableGhost, deactivateMoveableGhost, updateGhostSize } = useDropVirtualMoveableGhost();

    // rAF ref to throttle FlexContainer drop-target updates
    const flexRafRef = useRef(null);

    // // Monitor drag layer to update ghost position continuously
    const { isDragging, clientOffset, draggedItem } = useDragLayer((monitor) => ({
      isDragging: monitor.isDragging(),
      clientOffset: monitor.getClientOffset(),
      draggedItem: monitor.getItem(),
    }));
    // // // Cleanup ghost when drag ends
    useEffect(() => {
      if (!isDragging) {
        if (flexRafRef.current) {
          cancelAnimationFrame(flexRafRef.current);
          flexRafRef.current = null;
        }
        deactivateMoveableGhost();
        if (isFlexContainer) {
          setFlexContainerDropTarget(null);
        }
        setIsHoveringRestrictedDropTarget(false);
      }
    }, [
      id,
      isDragging,
      deactivateMoveableGhost,
      isFlexContainer,
      setFlexContainerDropTarget,
      setIsHoveringRestrictedDropTarget,
    ]);

    useEffect(() => {
      if (id !== 'canvas' || !isDragging || !clientOffset || !draggedItem?.component?.defaultSize) return;

      if (!isPointerOverCanvasArea(clientOffset.x, clientOffset.y)) return;

      const hoveredCanvasId = findNewParentIdFromMousePosition(clientOffset.x, clientOffset.y, id);
      if (hoveredCanvasId) {
        setCurrentDragCanvasId(hoveredCanvasId);
      } else {
        setCurrentDragCanvasId('canvas');
      }

      // Constant pixel width based on the main canvas grid (see hover handler note).
      const mainCanvasGridWidth = useGridStore.getState().subContainerWidths.canvas || gridWidth;
      const componentSize = {
        width: mainCanvasGridWidth * draggedItem.component.defaultSize.width,
        height: draggedItem.component.defaultSize.height,
      };

      activateMoveableGhost(componentSize, clientOffset, realCanvasRef);
      updateGhostSize(componentSize);
    }, [
      id,
      isDragging,
      clientOffset,
      draggedItem,
      activateMoveableGhost,
      updateGhostSize,
      gridWidth,
      setCurrentDragCanvasId,
    ]);

    // Only a row after the first of a row-scoped widget is a read-only mirror (row 0 is the editable one). A canvas
    // with no row index is not a row at all: a pack or library component's named drop area (ToolJet.Slot).
    const isRowScopedNonEditableInstance = useMemo(
      () => index !== null && index !== 0 && ROW_SCOPED_WIDGET_TYPES.includes(componentType),
      [index, componentType]
    );

    const isContainerReadOnly = useMemo(() => {
      return isRowScopedNonEditableInstance || currentMode === 'view';
    }, [isRowScopedNonEditableInstance, currentMode]);

    const [{ isOverCurrent }, drop] = useDrop({
      accept: 'box',
      canDrop: () => !isContainerReadOnly,
      hover: (item, monitor) => {
        if (isContainerReadOnly) {
          if (isRowScopedNonEditableInstance) {
            const clientOffset = monitor.getClientOffset();
            if (clientOffset) {
              const canvasId = findNewParentIdFromMousePosition(clientOffset.x, clientOffset.y, id);
              if (canvasId === id) {
                setIsHoveringRestrictedDropTarget(true);
              }
            }
          }
          return;
        }
        const clientOffset = monitor.getClientOffset();

        if (clientOffset) {
          const canvasId = findNewParentIdFromMousePosition(clientOffset.x, clientOffset.y, id);
          if (canvasId === id) {
            setIsHoveringRestrictedDropTarget(false);
            setCurrentDragCanvasId(id);

            // FlexContainer: compute and publish insertion index (rAF-throttled)
            if (componentType === 'FlexContainer') {
              if (!flexRafRef.current) {
                flexRafRef.current = requestAnimationFrame(() => {
                  flexRafRef.current = null;
                  const index = computeFlexInsertIndex(id, clientOffset.x, clientOffset.y, flexDirectionForFlex);
                  setFlexContainerDropTarget({ flexContainerId: id, index });
                });
              }
            }
          }
        }
        // Size the ghost using the MAIN canvas grid width so the ghost keeps a
        // (near) constant pixel width regardless of which subcontainer the cursor is
        // over. A button that is ~40px on the main canvas should stay ~40px inside a
        // subcontainer. onDrag re-snaps this px width to the current canvas's grid via
        // getDraggingWidgetWidth, matching the drop math in addNewWidgetToTheEditor.
        const mainCanvasGridWidth = useGridStore.getState().subContainerWidths.canvas || gridWidth;
        const componentSize = {
          width: mainCanvasGridWidth * (item.component?.defaultSize?.width ?? 0),
          height: item.component?.defaultSize?.height,
        };
        // Activate ghost from any container (main canvas OR modal/sub-canvas) so that
        // dropping a new widget directly into an open modal still produces a visible
        // drag preview - main canvas hover never fires when its drop region is covered
        // by the modal backdrop.
        if (clientOffset) {
          activateMoveableGhost(componentSize, clientOffset, realCanvasRef);
          updateGhostSize(componentSize);
        }
      },
    });

    const showEmptyContainer =
      currentMode === 'edit' &&
      (id === 'canvas' || componentType === 'ModuleContainer') &&
      components.length === 0 &&
      !isDragging;

    useEffect(() => {
      useGridStore.getState().actions.setSubContainerWidths(id, gridWidth);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [gridWidth, listViewMode, columns, id]);

    const handleCanvasClick = useCallback(
      (e) => {
        const realCanvas = e.target.closest('.real-canvas');
        const canvasId = realCanvas?.getAttribute('data-parentId');
        setFocusedParentId(canvasId);
        if (realCanvas) {
          const rect = realCanvas.getBoundingClientRect();
          const scrollLeft = realCanvas.scrollLeft || 0;
          const scrollTop = realCanvas.scrollTop || 0;
          const x = e.clientX - rect.left + scrollLeft;
          const y = e.clientY - rect.top + scrollTop;
          setLastCanvasClickPosition({ x, y });
        }
      },
      [setFocusedParentId, setLastCanvasClickPosition]
    );

    /* Due to some reason react-dnd does not identify the dragover element if this element is dynamically removed on drag. 
        Hence display is set to none on dragover and removed only when the component is added */

    const renderEmptyContainer = () => {
      if (components && components?.length !== 0) return;
      // Only the page canvas and a module container ever show the empty state; every other empty container (a tab, a
      // list row, a dialog body) mounted a hidden copy of it, AI build panel and modal included.
      if (id !== 'canvas' && componentType !== 'ModuleContainer') return null;

      const styles = {
        display: showEmptyContainer ? 'block' : 'none',
        ...(componentType === 'ModuleContainer' ? { height: '100%', width: '100%' } : {}),
      };

      return (
        <div style={styles}>
          {componentType === 'ModuleContainer' ? (
            <Suspense fallback={null}>
              <ModuleContainerBlank />
            </Suspense>
          ) : (
            <NoComponentCanvasContainer />
          )}
        </div>
      );
    };
    const sortedComponents = useSortedComponents(components, currentLayout, id, moduleId, isFlexContainer);

    return (
      <div
        ref={(el) => {
          realCanvasRef.current = el;
          drop(el);
        }}
        style={{
          height: id === 'canvas' ? `${canvasHeight}` : getSubContainerHeightAfterPadding(componentType),
          backgroundSize: `${gridWidth}px ${GRID_HEIGHT}px`,
          // Stops the hover outline being clipped. Skipped on mobile, where widget widths come from
          // the unpadded outer width and this would push them past the content box.
          padding: isMobileMainCanvas ? 0 : `${HOVER_CLICK_OUTLINE_BORDER}px`,
          backgroundColor:
            currentMode === 'view'
              ? computeViewerBackgroundColor(darkMode, canvasBgColor)
              : id === 'canvas'
                ? canvasBgColor
                : '#f0f0f0',
          width: '100%',
          maxWidth: (() => {
            // For Main Canvas
            if (id === 'canvas' || componentType === 'canvas-header' || componentType === 'canvas-footer') {
              return '100%';
            }
            // For Subcontainers
            return canvasWidth;
          })(),
          transform: 'translateZ(0)', //Very very imp --> Hack to make modal position respect canvas container, else it positions w.r.t window.
          ...styles,
          // Prevent the scroll when dragging a widget inside the container or moving out of the container
          overflow: isWidgetInSubContainerDragging ? 'hidden' : undefined,
          ...(id !== 'canvas' && appType !== 'module' && { backgroundColor: 'transparent' }), // Ensure the container's background isn't overridden by the canvas background color.
          ...(isEmbeddedModule && id === moduleId && { backgroundColor: 'transparent' }), // Embedded module root canvas inherits host app background
        }}
        className={cx('real-canvas', {
          'sub-canvas': id !== 'canvas' && appType !== 'module',
          // A moved widget's parent canvas re-renders when the drag starts (is-child-being-dragged), and
          // that className write would wipe the show-grid showGridLines added, so it is derived here too.
          'show-grid':
            (isDragging || isWidgetInSubContainerDragging) &&
            (index === 0 || index === null) &&
            currentMode === 'edit' &&
            appType !== 'module',
          'module-container': appType === 'module',
          'is-module-editor': isModuleEditor,
          'has-no-scroll': hasNoScroll,
          'is-child-being-dragged': !hasNoScroll && isWidgetInSubContainerDragging,
          'flex-container-canvas': isFlexContainer,
        })}
        id={id === 'canvas' ? 'real-canvas' : `canvas-${id}`}
        data-cy="real-canvas"
        data-parentId={id}
        data-row-scoped-readonly={isRowScopedNonEditableInstance || undefined}
        canvas-height={canvasHeight}
        onClick={handleCanvasClick}
        component-type={componentType}
      >
        {isFlexContainer ? (
          <>
            {sortedComponents.map((componentId) => (
              <WidgetWrapper
                id={componentId}
                key={componentId}
                currentLayout={currentLayout}
                gridWidth={gridWidth}
                subContainerIndex={index}
                onOptionChange={onOptionChange}
                onOptionsChange={onOptionsChange}
                inCanvas={true}
                readOnly={isContainerReadOnly}
                mode={currentMode}
                darkMode={darkMode}
                moduleId={moduleId}
                parentId={id}
                layoutMode="flex"
                containerWidth={containerCanvasWidth}
                flexDirection={flexDirectionForFlex}
                flexAlignItems={flexAlignItems}
                flexEqualHeights={flexEqualHeights}
                flexWraps={flexWraps}
                flexLayoutV2={flexLayoutV2}
                flexShouldStack={flexShouldStack}
              />
            ))}
            <FlexContainerDropIndicator flexContainerId={id} direction={flexDirectionForFlex} />
          </>
        ) : (
          <>
            <div
              className={cx('container-fluid rm-container p-0', {
                'drag-container-parent': id !== 'canvas',
              })}
              id={allowContainerSelect ? 'select-container' : 'rm-container'}
              component-id={id}
              data-parent-type={id === 'canvas' ? 'canvas' : componentType}
              style={{ height: !showEmptyContainer ? '100%' : 'auto' }} //TODO: remove hardcoded height & canvas condition
            >
              {sortedComponents.map((componentId) => (
                <WidgetWrapper
                  id={componentId}
                  key={componentId}
                  gridWidth={gridWidth}
                  subContainerIndex={index}
                  onOptionChange={onOptionChange}
                  onOptionsChange={onOptionsChange}
                  inCanvas={true}
                  readOnly={isContainerReadOnly}
                  mode={currentMode}
                  currentLayout={currentLayout}
                  darkMode={darkMode}
                  moduleId={moduleId}
                  parentId={id}
                />
              ))}
            </div>
            {renderEmptyContainer()}
          </>
        )}
      </div>
    );
  }
);

Container.displayName = 'Container';

export { Container };
