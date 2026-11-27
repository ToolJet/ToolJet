import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { HIDDEN_COMPONENT_HEIGHT } from '@/AppBuilder/AppCanvas/appCanvasConstants';
import {
  computeFlexChildFlexStyle,
  computeFlexChildFlexStyleV1,
  followContentInSlot,
  resolveFlexChildSizing,
} from './flexContainer.utils';

export const getFlexConfigWidgetTop = (widgetElement) => widgetElement?.offsetTop ?? 0;

export const useFlexWidgetLayout = ({
  layoutData,
  gridWidth,
  containerWidth,
  flexDirection,
  flexShouldStack,
  visibility,
  mode,
  isWidgetActive,
  enabled = true,
  measureWidth = false,
  dynamicHeight = false,
  temporaryHeight,
  // The child's box follows its content (dynamicHeightPolicy.boxFollowsContent): its slot then does too
  // (followContentInSlot), and the measured height above is not used.
  followsContent = false,
  stretch = false,
  wraps = true,
  // The parent container's layout version (_helpers/flexLayoutVersion.js): false keeps the lts-3.16 child sizing.
  layoutV2 = true,
}) => {
  const wrapperRef = useRef(null);
  const [configWidgetTop, setConfigWidgetTop] = useState(0);
  const [measuredWidth, setMeasuredWidth] = useState(null);
  const flexLayoutData = layoutData ?? {};
  const gridDerivedWidthPx = gridWidth * (flexLayoutData?.width ?? 1);
  const isFlexRow = flexDirection === 'row';

  const { fillWidth, widthPx, height, grow, minWidthPx } = resolveFlexChildSizing(flexLayoutData, {
    widthPx: gridDerivedWidthPx,
    height: flexLayoutData.height ?? 100,
  });

  const effectiveWidthPx = widthPx ?? gridDerivedWidthPx ?? 100;
  // Flex children do not use WidgetWrapper's absolute-positioned grid style,
  // so they also do not automatically pick up `temporaryLayouts.height` via
  // the normal grid wrapper path. Dynamic-height widgets such as Table and
  // Listview still write their measured height into temporaryLayouts, though.
  // If the flex item keeps using the authored layout height here, the child
  // may visually grow internally while the flex item's basis stays stale; the
  // parent FlexContainer then computes the same old height and any widget below
  // it remains in place. With dynamic height on, prefer the temporary height so flex
  // layout and dynamic-height reflow agree on the child's actual size.
  //
  // A child whose box follows its content is the exception: its slot follows the content itself, and the height it is
  // drawn at is only its floor (followContentInSlot).
  // A hidden child's slot is the editor's strip (the viewer does not draw it), whatever its content.
  const slotFollowsContent = dynamicHeight && followsContent && !!visibility;
  const visibleHeightPx =
    dynamicHeight && !slotFollowsContent
      ? (temporaryHeight ?? height ?? flexLayoutData.height ?? 100)
      : (height ?? flexLayoutData.height ?? 100);
  const effectiveHeightPx = visibility ? visibleHeightPx : mode === 'edit' ? HIDDEN_COMPONENT_HEIGHT : 0;
  const availableWidth = containerWidth ?? effectiveWidthPx;
  // A fill child in a row gets its share of the line from flexbox, so it is measured and rendered at that share. In a
  // container saved before the UI 2.0 layout it takes the whole line, and a fixed child keeps its width (lts-3.16).
  const isRowFill = layoutV2 && isFlexRow && fillWidth && !flexShouldStack;
  const shouldMeasure = measureWidth || isRowFill;
  let widgetWidth = fillWidth
    ? availableWidth
    : layoutV2
      ? Math.min(effectiveWidthPx, availableWidth)
      : effectiveWidthPx;
  if (isRowFill && measuredWidth != null) widgetWidth = measuredWidth;
  // The flex SLOT (wrapper / flex-basis) grows to the measured temp height via
  // `effectiveHeightPx`, but the WIDGET itself must render at its authored
  // canonical height — exactly like the grid path passes `newLayoutData.height`,
  // not the temp height. A dynamic-height leaf (TextArea, CodeEditor, …)
  // autosizes its own content and uses this prop only as its min-height floor.
  // Feeding the grown temp height here would ratchet that floor up with the
  // content so the widget could never shrink back when text is deleted.
  const authoredHeightPx = height ?? flexLayoutData.height ?? 100;
  const widgetHeight = visibility
    ? dynamicHeight
      ? authoredHeightPx
      : visibleHeightPx
    : mode === 'edit'
      ? HIDDEN_COMPONENT_HEIGHT
      : 0;
  const flexMainFill = isFlexRow ? fillWidth : false;
  const flexMainPx = isFlexRow ? effectiveWidthPx : effectiveHeightPx;

  if (flexShouldStack && !isFlexRow) {
    if (fillWidth) {
      widgetWidth = availableWidth;
    } else {
      widgetWidth = Math.min(effectiveWidthPx, availableWidth);
    }
  }

  const refreshConfigWidgetTop = useCallback(() => {
    const nextTop = getFlexConfigWidgetTop(wrapperRef.current);
    setConfigWidgetTop((currentTop) => (currentTop === nextTop ? currentTop : nextTop));
  }, []);

  useEffect(() => {
    if (!enabled || !isWidgetActive) return;
    refreshConfigWidgetTop();
  }, [
    enabled,
    isWidgetActive,
    refreshConfigWidgetTop,
    containerWidth,
    flexDirection,
    flexShouldStack,
    visibility,
    mode,
  ]);

  useLayoutEffect(() => {
    if (!enabled || !shouldMeasure) return undefined;
    const element = wrapperRef.current;
    if (!element) return undefined;
    const apply = () => {
      const nextWidth = wrapperRef.current?.clientWidth ?? 0;
      if (nextWidth > 0) {
        setMeasuredWidth((current) => (current === nextWidth ? current : nextWidth));
      }
    };
    apply(); // synchronous initial read — avoids a one-frame mis-scale on mount/drop
    const resizeObserver = new ResizeObserver(apply);
    resizeObserver.observe(element);
    return () => resizeObserver.disconnect();
  }, [enabled, shouldMeasure]);

  const isStretched = stretch && isFlexRow && !flexShouldStack && !!visibility;
  const flexSizing = { isFlexRow, flexShouldStack, fillWidth, effectiveWidthPx, effectiveHeightPx, availableWidth };
  const flexStyle = layoutV2
    ? computeFlexChildFlexStyle({ ...flexSizing, grow, minWidthPx, wraps })
    : computeFlexChildFlexStyleV1(flexSizing);
  const outerStyle = {
    ...(slotFollowsContent ? followContentInSlot(flexStyle, { isFlexRow, floorPx: effectiveHeightPx }) : flexStyle),
    // A stretched child of a row fills the line's height (its own height stays the floor); the card inside fills it.
    ...(isStretched ? { height: 'auto', minHeight: `${effectiveHeightPx}px`, alignSelf: 'stretch' } : {}),
    position: 'relative',
    display: !visibility && mode === 'view' ? 'none' : 'block',
    boxSizing: 'content-box',
    borderTop: !visibility && mode === 'edit' ? `1px dashed var(--border-accent-strong)` : 'none',
  };

  return {
    outerStyle,
    widgetWidth,
    measuredWidth,
    widgetHeight,
    wrapperRef,
    configWidgetTop,
    // Whether the child takes a share of the line (fill) or the width it was given (fixed); widgets read it as boxFit.
    fillWidth,
    configWidgetHeight: effectiveHeightPx || flexLayoutData.height,
    configHandleClassName: 'flex-child-config-handle',
    isStretched,
    refreshConfigWidgetTop,
  };
};
