import { BOX_PADDING, SUBCONTAINER_CANVAS_BORDER_WIDTH } from '@/AppBuilder/AppCanvas/appCanvasConstants';
import {
  computeEffectiveFlexDirection,
  flexCardHeaderPx,
  flexChildLineWidth,
  normalizeChildOrder,
  resolveFlexChildSizing,
} from '@/AppBuilder/Widgets/FlexContainer/flexContainer.utils';
import { usesFlexLayoutV2 } from '@/AppBuilder/_helpers/flexLayoutVersion';
import { getEffectiveLayout } from './layoutKeys';
import { resolveWidgetVisibility } from './visibility';

// ─────────────────────────────────────────────────────────────────────────────
// FlexContainer height.
//
// A grid container is as tall as its lowest child, because each child's saved
// `top` is where it sits. A FlexContainer places its children by flex rules
// instead: order, direction, wrapping, gap and padding decide where they land,
// and their saved tops mean nothing. A column of two children both saved at
// top 0 is `a + gap + b` tall, not `max(a, b)`.
//
// So the height is rebuilt from the children in render order and their current
// heights: stacked for a column, the tallest for a single-line row, and line
// by line for a wrapping row, packed the way the browser packs them.
//
// Containers saved before the UI 2.0 layout (flexLayoutVersion.js) keep the
// lts-3.16 rules where noted.
// ─────────────────────────────────────────────────────────────────────────────

// What FlexContainer.jsx draws when gap or padding is not set (`gap ?? 8`, `padding ?? 12`);
// kept equal so a default container measures as drawn.
const DEFAULT_GAP = 8;
const DEFAULT_PADDING = 12;

const toPx = (value, fallback) => {
  const number = Number.parseFloat(value);
  return Number.isFinite(number) ? number : fallback;
};

// The container's layout settings, read once.
const flexSettingsOf = (properties) => {
  const direction = computeEffectiveFlexDirection(properties.direction ?? 'column', properties.stackBelow ?? 'none');
  return {
    layoutV2: usesFlexLayoutV2(properties),
    gap: toPx(properties.gap, DEFAULT_GAP),
    padding: toPx(properties.padding, DEFAULT_PADDING),
    isRow: direction === 'row',
    wraps: properties.flexWrap === true,
  };
};

// A child that fits its own content can be shorter than it was drawn: a component pack widget, a shadcn-look Table,
// and a FlexContainer card or UI 2.0 row. Any other child is never shorter than drawn (a top-label input's drawn
// height includes its label row).
const fitsOwnContent = (childType, child) =>
  /^Shad[A-Z]/.test(childType) ||
  (childType === 'Table' && child?.styles?.tableLook === 'shadcn') ||
  (childType === 'FlexContainer' &&
    (child?.properties?.cardStyle === 'shadcnCard' ||
      (child?.properties?.direction === 'row' && usesFlexLayoutV2(child?.properties))));

// The children that take space, each with its height and width. A hidden child is drawn at 0 in a flex container,
// so it is left out; lts-3.16 kept its slot unless it collapses.
const measureChildren = (childIds, settings, availableWidth, args) => {
  const {
    currentLayout,
    contextIndices,
    moduleId,
    currentPageComponents,
    temporaryLayouts,
    getResolvedComponent,
    getExposedPropertyForAdditionalActions,
    calculateMoveableBoxHeightWithId,
  } = args;
  const children = [];

  for (const childId of childIds) {
    const definition = currentPageComponents?.[childId];
    const savedLayout = definition?.layouts?.[currentLayout];
    if (!savedLayout) continue;

    const child = getResolvedComponent(childId, contextIndices);
    const visible = resolveWidgetVisibility({
      componentId: childId,
      contextIndices,
      currentLayout,
      getResolvedComponent,
      getExposedPropertyForAdditionalActions,
    });
    if (!visible && (settings.layoutV2 || child?.properties?.collapseWhenHidden)) continue;

    const layout = getEffectiveLayout(
      childId,
      currentLayout,
      currentPageComponents,
      temporaryLayouts,
      contextIndices,
      moduleId
    );
    let height = layout?.height ?? savedLayout.height ?? 0;
    const childType = definition?.component?.component ?? '';
    if (!fitsOwnContent(childType, child)) {
      const drawnHeight = calculateMoveableBoxHeightWithId(
        childId,
        currentLayout,
        definition?.component?.definition?.styles
      );
      if (typeof drawnHeight === 'number') height = Math.max(height, drawnHeight);
    }

    const fallbackWidth = savedLayout.widthPx ?? layout?.widthPx ?? availableWidth;
    const { fillWidth, widthPx, minWidthPx } = resolveFlexChildSizing(layout, { widthPx: fallbackWidth, height });
    children.push({ height, width: widthPx ?? fallbackWidth, fillWidth, minWidthPx });
  }

  return children;
};

// The width a child takes on a line of a wrapping row. In the UI 2.0 layout a fill child is packed at its minimum
// width and grows afterwards (computeFlexChildFlexStyle); in lts-3.16 it takes the whole line (computeFlexChildFlexStyleV1).
const lineWidthOf = (child, { layoutV2 }, availableWidth) => {
  const width = Number.isFinite(child.width) ? child.width : availableWidth;
  if (layoutV2) return Math.min(flexChildLineWidth({ ...child, width }), availableWidth);
  return child.fillWidth ? availableWidth : width;
};

// A wrapping row, packed as the browser packs it: a child goes on the current line if it fits, else starts a new
// one. Each line is as tall as its tallest child, with the gap between lines.
const wrappedRowHeight = (children, settings, availableWidth) => {
  const lines = [];
  let line = null;
  for (const child of children) {
    const width = lineWidthOf(child, settings, availableWidth);
    if (line && line.width + settings.gap + width <= availableWidth) {
      line.width += settings.gap + width;
      line.height = Math.max(line.height, child.height);
    } else {
      line = { width, height: child.height };
      lines.push(line);
    }
  }
  return lines.reduce((total, { height }) => total + height, 0) + settings.gap * (lines.length - 1);
};

const contentHeightOf = (children, settings, availableWidth) => {
  if (!settings.isRow) {
    // A column: every child stacked, with the gap between them.
    return children.reduce((total, { height }) => total + height, 0) + settings.gap * (children.length - 1);
  }
  // A row that does not wrap is one line. So is a wrapping row whose width is not measured yet: one line is better
  // than guessed line breaks.
  if (!settings.wraps || !Number.isFinite(availableWidth)) {
    return Math.max(...children.map(({ height }) => height));
  }
  return wrappedRowHeight(children, settings, availableWidth);
};

/**
 * The FlexContainer's height: its children laid out by flex rules plus its chrome, never below its saved height
 * unless it is a card or a UI 2.0 row.
 *
 * `wrapperWidth` is the container's drawn width (padding included, border excluded), or null when not measured yet;
 * only a wrapping row uses it. The getters are the store's, for the container's module.
 */
export const resolveFlexContainerHeight = (args) => {
  const {
    componentId,
    currentLayout,
    contextIndices = null,
    moduleId = 'canvas',
    currentPageComponents,
    wrapperWidth,
    getResolvedComponent,
    getContainerChildrenMapping,
  } = args;
  const savedHeight = currentPageComponents?.[componentId]?.layouts?.[currentLayout]?.height ?? 0;
  const container = getResolvedComponent(componentId, contextIndices);
  const properties = container?.properties || {};
  const settings = flexSettingsOf(properties);

  // The children share the wrapper's width less the container's padding on both sides.
  const availableWidth = Number.isFinite(wrapperWidth)
    ? Math.max(wrapperWidth - settings.padding * 2, 0)
    : Number.POSITIVE_INFINITY;

  const childOrder = currentPageComponents?.[componentId]?.component?.definition?.properties?.childOrder?.value;
  const childIds = normalizeChildOrder(childOrder, getContainerChildrenMapping(componentId));
  const children = measureChildren(childIds, settings, availableWidth, { ...args, contextIndices, moduleId });
  if (children.length === 0) return savedHeight;

  // The widget's box padding (RenderWidget's BOX_PADDING, unless its padding
  // style is 'none') wraps the canvas too; lts-3.16 left it out.
  const boxPadding = !settings.layoutV2 || container?.styles?.padding === 'none' ? 0 : BOX_PADDING;
  const height =
    contentHeightOf(children, settings, availableWidth) +
    settings.padding * 2 +
    boxPadding * 2 +
    SUBCONTAINER_CANVAS_BORDER_WIDTH * 2 + // FlexContainer.jsx:133
    flexCardHeaderPx(properties);

  // A card and a UI 2.0 row always fit their content, so a row of cards shorter than drawn leaves no empty band.
  const noFloor = properties.cardStyle === 'shadcnCard' || (properties.direction === 'row' && settings.layoutV2);
  return noFloor ? height : Math.max(height, savedHeight);
};
