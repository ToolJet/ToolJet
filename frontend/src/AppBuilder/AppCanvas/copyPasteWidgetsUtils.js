import { v4 as uuidv4 } from 'uuid';
import { drawnLayoutFor, planGroupDrop, savedTopForNewWidget } from '@/AppBuilder/_stores/dynamicHeight/dropPlan';
import { deepClone } from '@/_helpers/utilities/utils.helpers';
import { componentTypes } from '../WidgetManager';
import useStore from '@/AppBuilder/_stores/store';
import { toast } from 'react-hot-toast';
import _, { debounce } from 'lodash';
import { useGridStore } from '@/_stores/gridStore';
import { findHighestLevelofSelection } from './Grid/gridUtils';
import { NO_OF_GRIDS, PROGRESS_LABEL_KEYS, isTabsType, isModalType } from './appCanvasConstants';
import { computeComponentName, getAllChildComponents } from './appCanvasUtils';
import { utilityFuncForNameSeed } from '@/_helpers/utils';
import { isSdkComponentType } from '@/AppBuilder/_helpers/sdkComponentTypes';
import * as pageRoots from '@ee/modules/CodeMode/AppBuilder/_hooks/codePageRoot';

const withoutCodePageRoots = pageRoots.withoutCodePageRoots ?? ((ids) => ids || []);

const getSelectedText = () => {
  let selectedText = '';
  if (window.getSelection) {
    selectedText = window.getSelection().toString();
  } else if (window.document.selection) {
    selectedText = document.selection.createRange().text;
  }
  return selectedText || null;
};

/** After a successful cut-paste, same payload as cut but `isCut: false` so the next paste allocates new IDs (copy path). */
function markClipboardAsCopyAfterCutPaste(copiedComponentObj) {
  if (!navigator.clipboard?.writeText) return;
  const clip = {
    ...copiedComponentObj,
    isCut: false,
    isCloning: false,
    pageId: useStore.getState().getCurrentPageId(),
  };
  navigator.clipboard.writeText(JSON.stringify(clip)).catch(() => {});
}

// TODO: Move this function to componentSlice
export const copyComponents = ({ isCut = false, isCloning = false }) => {
  const selectedText = window.getSelection()?.toString().trim();
  if (selectedText) {
    navigator.clipboard.writeText(selectedText);
    return;
  }

  const selectedComponents = useStore.getState().getSelectedComponentsDefinition();
  if (selectedComponents.length < 1) return getSelectedText();
  const allComponents = useStore.getState().getCurrentPageComponents();
  const currentPageId = useStore.getState().getCurrentPageId();
  // if parent is selected, then remove the parent from the selected components
  const filteredSelectedComponents = selectedComponents.filter((selectedComponent) => {
    const parentComponentId = isChildOfTabsOrCalendar(selectedComponent, allComponents)
      ? selectedComponent.component.parent.split('-').slice(0, -1).join('-')
      : selectedComponent?.component?.parent;
    if (parentComponentId) {
      // Check if the parent component is also selected
      const isParentSelected = selectedComponents.some((comp) => comp.id === parentComponentId);

      // If the parent is selected, filter out the child component
      if (isParentSelected) {
        return false;
      }
    }
    return true;
  });

  let newComponents = [],
    newComponentObj = {},
    addedComponentId = new Set();

  for (let selectedComponent of filteredSelectedComponents) {
    if (addedComponentId.has(selectedComponent.id)) continue;
    const events = useStore.getState().eventsSlice.getEventsByComponentsId(selectedComponent.id);
    const component = {
      component: allComponents[selectedComponent.id]?.component,
      layouts: allComponents[selectedComponent.id]?.layouts,
      parent: allComponents[selectedComponent.id]?.component?.parent,
      id: selectedComponent.id,
      events,
    };
    // Skip if this component has already been processed
    addedComponentId.add(selectedComponent.id);

    newComponents.push(component);
    const children = getAllChildComponents(allComponents, selectedComponent.id);

    if (children.length > 0) {
      newComponents.push(...children);
    }

    newComponentObj = {
      newComponents,
      isCut,
      isCloning,
      pageId: currentPageId,
    };
  }
  useStore.getState().setLastCanvasClickPosition(null);
  if (isCloning) {
    const parentId = allComponents[selectedComponents[0]?.id]?.component?.parent ?? undefined;
    debouncedPasteComponents(parentId, newComponentObj);
    toast.success('Component cloned successfully');
  } else if (isCut) {
    navigator.clipboard.writeText(JSON.stringify(newComponentObj));
    const cutIds = withoutCodePageRoots(
      selectedComponents.map((component) => component.id),
      useStore.getState().getCurrentPageComponents?.() ?? {}
    );
    if (cutIds.length) useStore.getState().deleteComponents(cutIds, 'canvas', { isCut });
  } else {
    navigator.clipboard.writeText(JSON.stringify(newComponentObj));
    const successMessage =
      newComponentObj?.newComponents?.length > 1 ? 'Components copied successfully' : 'Component copied successfully';
    toast.success(successMessage);
  }
};

const isChildOfTabsOrCalendar = (component, allComponents = [], componentParentId = undefined) => {
  const parentId = componentParentId ?? component.component?.parent?.split('-').slice(0, -1).join('-');
  const parentComponent = allComponents?.[parentId];
  if (parentComponent) {
    return (
      isTabsType(parentComponent.component.component) ||
      parentComponent.component.component === 'Calendar' ||
      parentComponent.component.component === 'Container' ||
      parentComponent.component.component === 'Accordion' ||
      parentComponent.component.component === 'Form' ||
      isModalType(parentComponent.component.component) ||
      isSdkComponentType(parentComponent.component.component)
    );
  }

  return false;
};

// A pasted or duplicated widget goes to the first free spot, at or below where it is pasted, in what the editor
// draws: with dynamic height a widget can be drawn taller, or lower, than it is saved. `startTop` is where it is
// pasted: the click, else where the copied widget is drawn (`drawnTop`). Free means clear of every widget's drawn box.
// The spot found is then saved at the top that draws the widget there (dynamicHeight/dropPlan.js).
function calculateComponentPosition(component, existingComponents, layout, targetParentId, { drawnTop } = {}) {
  const MAX_ITERATIONS = 1000;
  let safetyCounter = 0;

  const parentId = component.component?.parent ? component.component.parent : 'canvas';
  const gridWidth = useGridStore.getState().subContainerWidths[parentId];
  const lastCanvasClickPosition = useStore.getState().lastCanvasClickPosition;
  const state = useStore.getState();

  // Initialize position either from click or where the copied widget is drawn
  let newLeft = component.layouts[layout].left;
  let newTop = drawnTop ?? component.layouts[layout].top;

  if (lastCanvasClickPosition && (!component.component?.parent || component.component?.parent === targetParentId)) {
    newLeft = Math.round(lastCanvasClickPosition.x / gridWidth);
    newTop = Math.round(lastCanvasClickPosition.y / 10) * 10;
  }
  // Ensure component stays within bounds
  if (newLeft + component.layouts[layout].width > NO_OF_GRIDS) {
    newLeft = NO_OF_GRIDS - component.layouts[layout].width;
  }
  newLeft = Math.max(0, newLeft);
  newTop = Math.max(0, newTop);

  // Each widget's drawn box, sorted once
  const drawnBoxes = existingComponents
    .map((existing) => {
      const drawn = (existing.id && drawnLayoutFor(state, existing.id)) || existing.layouts[layout];
      return {
        top: drawn.top,
        height: drawn.height,
        left: existing.layouts[layout].left,
        width: existing.layouts[layout].width,
      };
    })
    .sort((a, b) => a.top - b.top);

  let foundSpace = false;
  while (!foundSpace && safetyCounter < MAX_ITERATIONS) {
    foundSpace = true;
    safetyCounter++;

    const hasOverlap = drawnBoxes.some((existing) => {
      // Skip distant components
      if (Math.abs(existing.top - newTop) > 1000) {
        return false;
      }

      const existingBottom = existing.top + existing.height;
      const existingRight = existing.left + existing.width;
      const newBottom = newTop + component.layouts[layout].height;
      const newRight = newLeft + component.layouts[layout].width;

      return newTop < existingBottom && newBottom > existing.top && newLeft < existingRight && newRight > existing.left;
    });

    if (hasOverlap) {
      foundSpace = false;
      newTop += 10;
    }
  }

  // Safety fallback
  if (safetyCounter >= MAX_ITERATIONS) {
    console.warn('Position calculation safety limit reached');
    newTop = 0;
    newLeft = 0;
  }

  // Saved at the top that draws it at the free spot found.
  const saved = savedTopForNewWidget(state, {
    id: component.id,
    parent: component.component?.parent ?? null,
    left: newLeft,
    width: component.layouts[layout].width,
    visibleTop: newTop,
  });
  return { newTop: saved?.savedTop ?? newTop, newLeft, visibleTop: newTop };
}

// The group is placed as one block, measured from where its widgets are drawn (`drawnTops`, else their saved tops), at
// the first free spot found for that block; its widgets are then saved together at the tops that draw them there,
// keeping the gaps they are drawn with (dynamicHeight/dropPlan.js).
function calculateGroupPosition(
  components,
  existingComponents,
  layout,
  targetParentId,
  { drawnTops = new Map() } = {}
) {
  // Filter top-level components
  const parentComponents = components.filter(
    (c) => !c.component?.parent || c.component?.component?.parent !== targetParentId
  );

  if (parentComponents.length === 0) {
    return components.map((component) => ({
      id: component.id,
      top: component.layouts[layout].top,
      left: component.layouts[layout].left,
    }));
  }
  const topOf = (component) => drawnTops.get(component.id) ?? component.layouts[layout].top;
  // Calculate group dimensions
  const bounds = parentComponents.reduce(
    (bounds, component) => {
      const compLayout = component.layouts[layout];
      return {
        minTop: Math.min(bounds.minTop, topOf(component)),
        minLeft: Math.min(bounds.minLeft, compLayout.left),
        maxRight: Math.max(bounds.maxRight, compLayout.left + compLayout.width),
        maxBottom: Math.max(bounds.maxBottom, topOf(component) + compLayout.height),
      };
    },
    { minTop: Infinity, minLeft: Infinity, maxRight: -Infinity, maxBottom: -Infinity }
  );
  const groupDimensions = {
    width: bounds.maxRight - bounds.minLeft,
    height: bounds.maxBottom - bounds.minTop,
  };

  // Create a virtual component representing the entire group
  const virtualGroupComponent = {
    component: {
      parent: targetParentId,
    },
    layouts: {
      [layout]: {
        top: bounds.minTop,
        left: bounds.minLeft,
        width: groupDimensions.width,
        height: groupDimensions.height,
      },
    },
  };

  // Use calculateComponentPosition to find a suitable position for the group
  const { newTop, newLeft, visibleTop } = calculateComponentPosition(
    virtualGroupComponent,
    existingComponents,
    layout,
    targetParentId
  );

  // Calculate position deltas
  const deltaTop = newTop - bounds.minTop;
  const deltaLeft = newLeft - bounds.minLeft;

  // The block's widgets on one grid canvas are saved at the tops that draw them where the block is placed.
  const canvas = parentComponents[0].component?.parent ?? null;
  const planned = parentComponents.filter((component) => (component.component?.parent ?? null) === canvas);
  const plan = planGroupDrop(useStore.getState(), {
    parent: canvas,
    widgets: planned.map((component) => ({
      id: component.id,
      left: component.layouts[layout].left + deltaLeft,
      width: component.layouts[layout].width,
      height: component.layouts[layout].height,
      visibleTop: visibleTop + topOf(component) - bounds.minTop,
    })),
  });

  // Return updated positions
  return components.map((component) => {
    const compLayout = component.layouts[layout];
    const isPasteTargetParent = component.component?.component?.parent === targetParentId;
    // Only update position for top-level components
    if (!component.component?.parent || !isPasteTargetParent) {
      return {
        id: component.id,
        top: plan?.layouts[component.id]?.top ?? compLayout.top + deltaTop,
        left: compLayout.left + deltaLeft,
      };
    }

    // Keep child components in their relative positions
    return {
      id: component.id,
      top: compLayout.top,
      left: compLayout.left,
    };
  });
}

export const debouncedPasteComponents = debounce(pasteComponents, 300);

export function resolvePastedComponentName({
  isCut,
  isCloning,
  originalName,
  componentType,
  mergedComponents,
  componentDef = {},
}) {
  if (isCut && !isCloning && typeof originalName === 'string' && originalName.length > 0) {
    const taken = Object.values(mergedComponents).some((c) => c.component.name === originalName);
    if (!taken) {
      return originalName;
    }
  }
  return computeComponentName(utilityFuncForNameSeed(componentDef), mergedComponents, undefined, {
    skipRegistry: isSdkComponentType(componentDef.component?.component),
  });
}

export async function pasteComponents(targetParentId, copiedComponentObj) {
  const finalComponents = [];
  const componentMap = {};
  let parentComponent = undefined;
  const components = useStore.getState().getCurrentPageComponents();
  const currentPageId = useStore.getState().getCurrentPageId();
  const { isCut = false, pageId, isCloning = false, newComponents: pastedComponents = [] } = copiedComponentObj;
  const isGroup = findHighestLevelofSelection(pastedComponents).length > 1;

  // Prevent pasting if the parent subcontainer was deleted during a cut operation
  if (
    targetParentId &&
    // Check if targetParentId is deleted from the components
    !Object.keys(components).find(
      (key) =>
        targetParentId === key ||
        ((isTabsType(components?.[key]?.component.component) ||
          isSdkComponentType(components?.[key]?.component.component)) &&
          targetParentId?.split('-')?.slice(0, -1)?.join('-') === key) ||
        (['Container', 'Form', 'ModalV2', 'ShadDialog', 'Accordion'].includes(components?.[key]?.component.component) &&
          ['header', 'footer'].some((section) => targetParentId.includes(section)))
    )
  ) {
    return;
  }
  if (targetParentId) {
    const id = Object.keys(components).filter((key) => targetParentId.startsWith(key));
    parentComponent = components[id];
  }

  const componentIdMappingSet = new Map(),
    formComponentIds = new Set(),
    sourceDrawnTops = new Map(); // pasted id → where the copied widget is drawn

  pastedComponents.forEach((component) => {
    component = deepClone(component);
    const newComponentId = isCut ? component.id : uuidv4();
    if (!isCut) componentIdMappingSet.set(component.id, newComponentId);
    if (component.component.component === 'Form') formComponentIds.add(newComponentId);
    const mergedComponents = {
      ...components,
      ...Object.fromEntries(finalComponents.map((c) => [c.id, c])),
    };

    const componentName = resolvePastedComponentName({
      isCut,
      isCloning,
      originalName: component.component.name,
      componentType: component.component.component,
      mergedComponents,
      componentDef: component,
    });
    const parentRef = component.isParentTabORCalendar
      ? component.component.parent.split('-').slice(0, -1).join('-')
      : component.component.parent;
    const isParentAlsoCopied = parentRef && componentMap[parentRef];

    componentMap[component.id] = newComponentId;
    let isChild = isParentAlsoCopied ? component.component.parent : targetParentId;

    const componentMeta = componentTypes.find((comp) => comp.component === component?.component?.component);
    const componentData = _.merge({}, componentMeta, component.component);
    // Lodash deep-merges arrays by index, which leaks seed column properties (columnSize, objectFit, etc.)
    // from the default Table widget config into the user's pasted columns. Override the columns array.
    const pastedColumns = component.component?.definition?.properties?.columns;
    if (componentData?.component === 'Table' && pastedColumns) {
      componentData.definition.properties.columns = deepClone(pastedColumns);
    }
    // A progress label still holding the source's own seeded binding follows the copy; any other label is kept.
    const labelKey = PROGRESS_LABEL_KEYS[componentData?.component];
    const pastedLabel = labelKey && componentData.definition?.properties?.[labelKey];
    if (pastedLabel?.value === `{{components.${component.id}.value}}%`) {
      pastedLabel.value = `{{components.${newComponentId}.value}}%`;
    }
    // Same array-index-merge issue affects any widget storing options as an array of objects
    // (RadioButtonV2, DropdownV2, MultiselectV2) - override with the pasted value directly.
    const pastedOptions = component.component?.definition?.properties?.options;
    if (Array.isArray(pastedOptions?.value) && componentData?.definition?.properties?.options) {
      componentData.definition.properties.options = deepClone(pastedOptions);
    }
    if (targetParentId && !componentData.parent) {
      isChild = component.component.parent;
    }

    if (!parentComponent && !isParentAlsoCopied && !isCloning) {
      isChild = undefined;
      componentData.parent = null;
    }
    if (parentComponent && !component.isParentTabORCalendar) {
      componentData.parent = isParentAlsoCopied ?? targetParentId;
    } else if (isChild && component.isParentTabORCalendar) {
      const parentId = component.component.parent.split('-').slice(0, -1).join('-');
      const childTabId = component.component.parent.split('-').at(-1);
      componentData.parent = `${componentMap[parentId]}-${childTabId}`;
    } else if (isChild) {
      const isParentInMap = componentMap[isChild] !== null;
      componentData.parent = isParentInMap ? componentMap[isChild] : isChild;
    } else if (targetParentId === 'canvas-header' || targetParentId === 'canvas-footer') {
      componentData.parent = targetParentId;
    }

    const currentLayout = useStore.getState().currentLayout;

    componentData.definition.others.showOnDesktop.value = currentLayout === 'desktop' ? `{{true}}` : `{{false}}`;
    componentData.definition.others.showOnMobile.value = currentLayout === 'mobile' ? `{{true}}` : `{{false}}`;

    // Adjust width only when the widget's immediate layout parent actually changes to a different subcontainer.
    // Skip when the parent is part of the same paste: children stay in that parent's grid (same as copy source).
    // Also compare resolved parents, not targetParentId — children would wrongly use canvas width vs container.
    let width = component.layouts[currentLayout].width;

    const layoutParentBefore = component.component?.parent ?? null;
    const layoutParentAfter = componentData.parent ?? null;

    if (!isCloning && !isParentAlsoCopied && layoutParentBefore !== layoutParentAfter) {
      const newParentKey = layoutParentAfter ?? 'canvas';
      const oldParentKey = layoutParentBefore ?? 'canvas';
      const containerWidth = useGridStore.getState().subContainerWidths[newParentKey];
      const oldContainerWidth = useGridStore.getState().subContainerWidths[oldParentKey];
      if (containerWidth && oldContainerWidth) {
        width = Math.round((width * oldContainerWidth) / containerWidth);
      }
    }

    // A copy of a grown widget is saved at the height it is drawn at, as a moved one is (dynamic height D2).
    const sourceDrawn = drawnLayoutFor(useStore.getState(), component.id);
    const height = Math.max(component.layouts[currentLayout].height ?? 0, sourceDrawn?.height ?? 0);
    if (sourceDrawn) sourceDrawnTops.set(newComponentId, sourceDrawn.top);

    component.layouts[currentLayout] = {
      ...component.layouts[currentLayout],
      width,
      height,
    };

    const newComponent = {
      component: {
        ...componentData,
        name: componentName,
      },
      layouts: component.layouts,
      id: newComponentId,
      name: componentName,
      events: component.events,
    };

    finalComponents.push(newComponent);
  });
  const canAddToParent = useStore.getState().canAddToParent;
  const fc = finalComponents.filter((component) => {
    return canAddToParent(component?.component.parent, component?.component.component, undefined, component?.component);
  });
  const filteredFinalComponents = fc.map((component) => {
    if (formComponentIds.has(component.id)) {
      const fields = component.component.definition?.properties?.fields?.value || [];
      fields.forEach((field) => {
        field.componentId = componentIdMappingSet.get(field.componentId) || field.componentId;
      });
    }
    return component;
  });

  const filteredComponentsCount = filteredFinalComponents.length;

  let pasteSucceeded = false;
  if (filteredComponentsCount < 0) return;

  if (currentPageId === pageId) {
    const components = useStore.getState().getCurrentPageComponents();
    const finalComponentWithUpdatedLayout = filteredFinalComponents.map((component) => {
      const layout = useStore.getState().currentLayout;
      let existingComponents = [];

      // Include all components for position calculation
      // With their ids, to read where each is drawn
      const withIds = Object.entries(components).map(([id, c]) => ({ ...c, id }));
      if (component.component.parent) {
        existingComponents = withIds.filter((c) => c.component.parent === component.component.parent);
      } else {
        existingComponents = withIds;
      }

      // NOTE: this used to read `finalComponentWithUpdatedLayout || []` — a TDZ
      // self-reference (this .map callback runs while that const is still being
      // initialized) that ES5 output evaluated as `undefined`. So already-pasted
      // components were never actually included in position calculations. Historical
      // behavior preserved; to make the original intent work, accumulate processed
      // components in a separate array declared before this map.
      const processedComponents = [];
      existingComponents = [...existingComponents, ...processedComponents];
      if (isGroup) {
        // Handle group positioning
        const groupPositions = calculateGroupPosition(
          filteredFinalComponents,
          existingComponents,
          layout,
          targetParentId,
          { drawnTops: sourceDrawnTops }
        );
        const position = groupPositions.find((pos) => pos.id === component.id);

        return {
          ...component,
          layouts: {
            ...component.layouts,
            [layout]: {
              ...component.layouts[layout],
              top: position.top,
              left: position.left,
            },
          },
        };
      } else {
        // Handle single component positioning
        const { newTop, newLeft } = calculateComponentPosition(component, existingComponents, layout, targetParentId, {
          drawnTop: sourceDrawnTops.get(component.id),
        });
        return {
          ...component,
          layouts: {
            ...component.layouts,
            [layout]: {
              ...component.layouts[layout],
              top: newTop,
              left: newLeft,
            },
          },
        };
      }
    });

    pasteSucceeded = await useStore.getState().pasteComponents(finalComponentWithUpdatedLayout);
  } else {
    pasteSucceeded = await useStore.getState().pasteComponents(filteredFinalComponents);
  }

  if (pasteSucceeded && isCut && !isCloning) {
    markClipboardAsCopyAfterCutPaste(copiedComponentObj);
  }

  pasteSucceeded &&
    filteredComponentsCount > 0 &&
    !isCloning &&
    toast.success(`Component${filteredComponentsCount > 1 ? 's' : ''} pasted successfully`);
}
