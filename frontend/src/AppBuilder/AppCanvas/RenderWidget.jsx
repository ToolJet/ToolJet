import { WidgetTooltipScope } from '@/AppBuilder/_contexts/AppBuilderTooltipContext';
import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { TrackedSuspense } from './SuspenseTracker';
import useStore from '@/AppBuilder/_stores/store';
import { shallow } from 'zustand/shallow';
import { getComponentToRender } from '@/AppBuilder/_helpers/editorHelpers';
import * as strictMode from '@ee/modules/CodeMode/AppBuilder/Widgets/LibraryComponent/isolation/strictMode';
import { OverlayTrigger } from 'react-bootstrap';
import { renderTooltip } from '@/_helpers/appUtils';
import { useTranslation } from 'react-i18next';
import FallbackBoundary from '@/_ui/ErrorBoundary/FallbackBoundary';
import { BOX_PADDING } from './appCanvasConstants';
import WidgetTooltip from './WidgetTooltip';
// UI 2.0's built-in widgets are not on this branch (components come from packs); the policies below that name them
// stay for the core, with no types listed.
const SHADCN_COMPONENTS = [];
import { normalizeLayoutContext } from '@/AppBuilder/_stores/utils/dynamicHeightReflow';
import { isSdkComponentType } from '@/AppBuilder/_helpers/sdkComponentTypes';
import { isDynamicHeightLiveInEditor, isDynamicHeightV2Enabled } from '@/AppBuilder/_stores/dynamicHeight/flags';

const SHOULD_ADD_BOX_SHADOW_AND_VISIBILITY = [
  'Table',
  'Pagination',
  'TextInput',
  'TextArea',
  'PasswordInput',
  'EmailInput',
  'PhoneInput',
  'CurrencyInput',
  'NumberInput',
  'Text',
  'Checkbox',
  'Button',
  'ToggleSwitchV2',
  'DropdownV2',
  'MultiselectV2',
  'RadioButtonV2',
  'Icon',
  'Image',
  'SvgImage',
  'DatetimePickerV2',
  'DaterangePicker',
  'DatePickerV2',
  'TimePicker',
  'Divider',
  'VerticalDivider',
  'Link',
  'Form',
  'FilePicker',
  'FileInput',
  'Tabs',
  'RangeSliderV2',
  'Statistics',
  'StarRating',
  'PopoverMenu',
  'Tags',
  'CircularProgressBar',
  'Kanban',
  'ProgressBar',
  'AudioRecorder',
  'Camera',
  'RichTextEditor',
  'Calendar',
  'JSONExplorer',
  'JSONEditor',
  'IFrame',
  'Accordion',
  'ReorderableList',
  'KeyValuePair',
  'ColorPicker',
  'Html',
  'FileButton',
  'ButtonGroupV2',
  'Listview',
  'FlexContainer',
  'TagsInput',
  'TreeSelect',
  'Cascader',
  'ModalV2',
  'Container',
  'Timeline',
];

const WIDGETS_WITH_PORTALED_CONTENT = ['ModalV2', 'ShadDialog'];
// Statistics owns its card tooltip so a cut-off text's own tooltip can take priority over it.
const WIDGETS_WITH_OWN_TOOLTIP = [...WIDGETS_WITH_PORTALED_CONTENT, 'Statistics'];

// A saved component whose type this build does not register (a retired widget, a widget from a newer ToolJet): a quiet
// box in its slot instead of an error that takes the page down.
const UnavailableWidget = () => (
  <div
    data-cy="unavailable-widget"
    style={{
      height: '100%',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      border: '1px dashed var(--cc-weak-border, #d0d5dd)',
      borderRadius: 6,
      color: 'var(--cc-placeholder-text, #667085)',
      fontSize: 12,
      textAlign: 'center',
      padding: 4,
    }}
  >
    This widget is not available
  </div>
);

// Events whose fireEvent promise settles when the app's handlers have finished, for widgets that wait on them.
const AWAITED_EVENTS = ['onNewRowsAdded'];

const RenderWidget = ({
  id,
  widgetHeight,
  componentType,
  subContainerIndex,
  resolveIndex,
  nearestListviewId,
  effectiveSubContainerIndex,
  onOptionChange,
  onOptionsChange,
  widgetWidth,
  inCanvas = false,
  darkMode,
  moduleId,
  currentMode,
  currentLayout,
  boxFit,
  boxStretch,
}) => {
  const component = useStore((state) => state.getComponentDefinition(id, moduleId)?.component, shallow);
  const getDefaultStyles = useStore((state) => state.debugger.getDefaultStyles, shallow);
  const componentCount = useStore((state) => state.getContainerChildrenMapping(id)?.length || 0, shallow);
  const getExposedPropertyForAdditionalActions = useStore(
    (state) => state.getExposedPropertyForAdditionalActions,
    shallow
  );
  const componentName = component?.name;
  const [key, setKey] = useState(Math.random());
  const resolvedProperties = useStore(
    (state) => state.getResolvedComponent(id, resolveIndex, moduleId)?.properties,
    shallow
  );

  const resolvedStyles = useStore((state) => state.getResolvedComponent(id, resolveIndex, moduleId)?.styles, shallow);
  // Per-widget custom CSS class is gated by the `customStyling` enterprise license flag.
  // When the license is absent we skip applying the class to the DOM, but the saved value
  // stays in the schema/DB so it re-applies if the license is re-enabled.
  const hasCustomStyling = useStore((state) => state.license.featureAccess?.customStyling);
  const fireEvent = useStore((state) => state.eventsSlice.fireEvent, shallow);
  const resolvedGeneralProperties = useStore(
    (state) => state.getResolvedComponent(id, resolveIndex, moduleId)?.general,
    shallow
  );
  const resolvedGeneralStyles = useStore(
    (state) => state.getResolvedComponent(id, resolveIndex, moduleId)?.generalStyles,
    shallow
  );
  const unResolvedValidation = component?.definition?.validation || {};
  const validateWidget = useStore((state) => state.validateWidget, shallow);
  const setExposedValue = useStore((state) => state.setExposedValue, shallow);
  const setExposedValues = useStore((state) => state.setExposedValues, shallow);
  const setExposedValuePerRow = useStore((state) => state.setExposedValuePerRow, shallow);
  const setExposedValuesPerRow = useStore((state) => state.setExposedValuesPerRow, shallow);
  const setDefaultExposedValues = useStore((state) => state.setDefaultExposedValues, shallow);
  const resetComponentExposedValues = useStore((state) => state.resetComponentExposedValues, shallow);
  const resetComponentExposedValuesPerRow = useStore((state) => state.resetComponentExposedValuesPerRow, shallow);
  const resolvedValidation = useStore(
    (state) => state.getResolvedComponent(id, resolveIndex, moduleId)?.validation,
    shallow
  );
  const parentId = component?.parent;

  // Compute outer indices for this component's parent's custom resolvables
  // resolveIndex = [outerIdx, middleIdx, innerIdx] → parentOuterIndices = [outerIdx, middleIdx]
  // The last index is the immediate parent's row index (subContainerIndex)
  const parentOuterIndices = useMemo(() => {
    if (!resolveIndex) return [];
    const indices = Array.isArray(resolveIndex) ? resolveIndex : [resolveIndex];
    if (indices.length <= 1) return [];
    return indices.slice(0, -1);
  }, [resolveIndex]);

  const customResolvables = useStore((state) => {
    const lookupId = nearestListviewId || parentId;
    let base = state.resolvedStore.modules[moduleId]?.customResolvables?.[lookupId];
    if (!base) return base;
    // Navigate through outer indices to reach the correct nested level
    for (let i = 0; i < parentOuterIndices.length; i++) {
      base = base?.[parentOuterIndices[i]];
      if (!base) return undefined;
    }
    return base;
  }, shallow);
  const { t } = useTranslation();
  const transformedStyles = getDefaultStyles(resolvedStyles, componentType);

  const isDisabled = useStore((state) => {
    const component = state.getResolvedComponent(id, resolveIndex, moduleId);
    const componentExposedDisabled = getExposedPropertyForAdditionalActions(id, resolveIndex, 'isDisabled', moduleId);
    if (componentExposedDisabled !== undefined) return componentExposedDisabled;
    return component?.properties?.disabledState || component?.styles?.disabledState;
  });

  const isLoading = useStore((state) => {
    const component = state.getResolvedComponent(id, resolveIndex, moduleId);
    const componentExposedLoading = getExposedPropertyForAdditionalActions(id, resolveIndex, 'isLoading', moduleId);
    if (componentExposedLoading !== undefined) return componentExposedLoading;
    return component?.properties?.loadingState || component?.styles?.loadingState;
  });

  // Editor POC (PDF Q51): a selected hidden widget is revealed, so the widget
  // renders its content and measures like a visible one.
  const isRevealed = useStore(
    (state) =>
      isDynamicHeightLiveInEditor() &&
      state.modeStore?.modules?.[moduleId || 'canvas']?.currentMode === 'edit' &&
      state.selectedComponents.includes(id) &&
      !(resolvedProperties?.visibility ?? true),
    shallow
  );

  const obj = {
    properties: { ...resolvedGeneralProperties, ...resolvedProperties, ...(isRevealed && { visibility: true }) },
    styles: { ...resolvedGeneralStyles, ...transformedStyles },
    validation: resolvedValidation,
    ...(componentType === 'CustomComponent' && { component }),
  };

  const validate = useCallback(
    (value) =>
      validateWidget({
        ...{ widgetValue: value },
        ...{ validationObject: unResolvedValidation },
        customResolveObjects: customResolvables?.[effectiveSubContainerIndex] ?? {},
        componentType,
        nearestListviewId,
        rowIndex: effectiveSubContainerIndex,
        moduleId,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      validateWidget,
      customResolvables,
      effectiveSubContainerIndex,
      unResolvedValidation,
      resolvedValidation,
      moduleId,
      nearestListviewId,
      componentType,
    ]
  );

  const resetComponent = useCallback(() => {
    setKey(Math.random());
  }, []);

  const resetExposedVariables = useCallback(() => {
    if (nearestListviewId && resolveIndex) {
      // Inside a ListView — per-row reset (flat reset would clear every row's array slot)
      const indices = Array.isArray(resolveIndex) ? resolveIndex : [resolveIndex];
      resetComponentExposedValuesPerRow(id, indices, moduleId);
    } else {
      resetComponentExposedValues(id, moduleId);
    }
  }, [id, moduleId, resetComponentExposedValues, resetComponentExposedValuesPerRow, nearestListviewId, resolveIndex]);

  const ComponentToRender = useMemo(
    () => (strictMode.strictWidgetRefused?.(componentType) ? null : getComponentToRender(componentType)),
    [componentType]
  );
  const setExposedVariable = useCallback(
    (key, value) => {
      if (nearestListviewId && resolveIndex) {
        // Inside a ListView — per-row store write
        const indices = Array.isArray(resolveIndex) ? resolveIndex : [resolveIndex];

        setExposedValuePerRow(id, key, value, indices, moduleId);
        // updateDependencyValues called internally — no duplicate call
      } else {
        // Not inside a ListView — flat store write (existing path)
        setExposedValue(id, key, value, moduleId);
        // setExposedValue calls updateDependencyValues internally — no duplicate call
      }
      // ALWAYS call onOptionChange if provided (for any subcontainer that still uses it)
      if (onOptionChange !== null) {
        onOptionChange(key, value, id, subContainerIndex);
      }
    },
    [
      id,
      setExposedValue,
      setExposedValuePerRow,
      subContainerIndex,
      onOptionChange,
      moduleId,
      nearestListviewId,
      resolveIndex,
    ]
  );
  const setExposedVariables = useCallback(
    (exposedValues) => {
      if (nearestListviewId && resolveIndex) {
        // Inside a ListView — per-row store write
        const indices = Array.isArray(resolveIndex) ? resolveIndex : [resolveIndex];
        setExposedValuesPerRow(id, exposedValues, indices, moduleId);
      } else {
        // Not inside a ListView — flat store write (existing path)
        setExposedValues(id, 'components', exposedValues, moduleId);
      }
      if (onOptionsChange !== null) {
        onOptionsChange(exposedValues, id, subContainerIndex);
      }
    },
    [
      id,
      setExposedValues,
      setExposedValuesPerRow,
      onOptionsChange,
      moduleId,
      subContainerIndex,
      nearestListviewId,
      resolveIndex,
    ]
  );
  const fireEventWrapper = useCallback(
    (eventName, options) => {
      const handled = fireEvent(
        eventName,
        id,
        moduleId,
        customResolvables?.[effectiveSubContainerIndex] ?? {},
        options,
        resolveIndex ?? null
      );
      // Every other event resolves at once, as it always did; only these let a widget wait for the app's handlers.
      return AWAITED_EVENTS.includes(eventName) ? Promise.resolve(handled) : Promise.resolve();
    },
    [fireEvent, id, customResolvables, effectiveSubContainerIndex, moduleId, resolveIndex]
  );

  const onComponentClick = useStore((state) => state.eventsSlice.onComponentClickEvent);
  setDefaultExposedValues(id, parentId, componentType, moduleId);
  // A widget's mount writes (its exposed values, its id) are held in the store's exposed-value batch and applied with
  // every other widget mounting in the same commit, in one store update. Each write on its own re-ran every mounted
  // widget's store selectors, so a page of N widgets cost N x N selector runs as it mounted, and the page switch's own
  // batch is already flushed by the time the widgets' effects run. Opened in a layout effect (all of a commit's layout
  // effects run before its passive ones), closed in the passive effect below, which runs after the widget's own (a
  // child's passive effects run first); the batch is ref-counted, so the last widget to close applies the writes.
  const mountHold = useRef(null);
  useLayoutEffect(() => {
    const release = useStore.getState().holdExposedValueWrites();
    mountHold.current = release;
    const fallback = setTimeout(release, 0);
    return () => {
      clearTimeout(fallback);
      release();
    };
  }, []);
  useEffect(() => {
    setExposedVariable('id', id);
    mountHold.current?.();
    mountHold.current = null;
  }, []);

  // A hidden child of a FlexContainer always renders at 0 (flex flow has no slot to keep), so its visibility changes
  // reflow like collapseWhenHidden ones: a card's height computed before its hidden empty state resolved kept the
  // empty state's 180px as a blank band.
  const inFlexFlow = useStore(
    (state) =>
      !!parentId &&
      state.getComponentDefinition(parentId.slice(0, 36), moduleId)?.component?.component === 'FlexContainer'
  );
  const collapseWhenHidden = (resolvedProperties?.collapseWhenHidden ?? false) || inFlexFlow;
  const resolvedWidgetVisibility = useStore((state) => {
    const resolved = state.getResolvedComponent(id, resolveIndex, moduleId);
    const exposed = getExposedPropertyForAdditionalActions(id, resolveIndex, 'isVisible', moduleId);
    if (exposed !== undefined) return exposed;
    return resolved?.properties?.visibility ?? resolved?.styles?.visibility ?? true;
  }, shallow);
  useEffect(() => {
    if (currentMode !== 'view' && !isDynamicHeightV2Enabled()) return;
    if (!collapseWhenHidden) return;
    const contextIndices = normalizeLayoutContext(resolveIndex);
    const handle = requestAnimationFrame(() => {
      useStore.getState().scheduleReflow(id, currentLayout, false, contextIndices, moduleId);
    });
    return () => cancelAnimationFrame(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedWidgetVisibility, collapseWhenHidden, currentMode]);

  if (!component) return null;

  // Pick the tooltip source — some widgets keep tooltip under `properties`,
  // others under `general`. SHOULD_ADD_BOX_SHADOW_AND_VISIBILITY enumerates
  // the former group. shadcn pack widgets keep it under properties too. Those fall back to
  // `general` while a widget's data migration is still pending (async migration mode), so a
  // saved tooltip is not blank for a release.
  const isShadowedWidget =
    SHOULD_ADD_BOX_SHADOW_AND_VISIBILITY.includes(component?.component) ||
    SHADCN_COMPONENTS.includes(component?.component);
  const userTooltipContent = isShadowedWidget
    ? resolvedProperties?.tooltip || resolvedGeneralProperties?.tooltip
    : resolvedGeneralProperties?.tooltip;
  const userTooltipFormat = isShadowedWidget
    ? resolvedProperties?.tooltipFormat
    : resolvedGeneralProperties?.tooltipFormat;
  const hasUserTooltip = !!String(userTooltipContent ?? '').trim();
  const selfScopesTooltip = WIDGETS_WITH_OWN_TOOLTIP.includes(component?.component);

  // User-defined CSS class(es), gated by the customStyling license. Trimmed + whitespace-collapsed.
  const userCssClass = hasCustomStyling ? (resolvedStyles?.cssClass ?? '').trim().replace(/\s+/g, ' ') : '';
  // A shadcn pack widget draws its own disabled and loading states (half opacity, a skeleton); the wrapper's
  // .disabled halved it again, and a disabled toolbar button read at a quarter opacity, near invisible.
  const isDisabledOrLoading =
    !['Modal', 'ModalV2', 'ShadDialog', 'CircularProgressBar'].includes(component.component) &&
    !SHADCN_COMPONENTS.includes(component.component) &&
    // A pack component (LibraryComponent) shows loading itself, its own look or the host's spinner: dimmed here too,
    // its skeleton read at half strength.
    (isDisabled || (isLoading && !isSdkComponentType(component.component)));
  // A disabled UI 2.0 widget is dimmed here, once, to the same half opacity as a native widget's .disabled, whatever
  // it draws (a Stat, a Hero, Tabs dimmed nothing; an Input only its box). Its parts that dim themselves when disabled
  // keep full opacity inside it (Ui2/_shared/styles/shadcn.scss). Loading is its own state and is not dimmed; input
  // stays blocked by the widget itself, so tooltips still show.
  const isUi2Disabled =
    SHADCN_COMPONENTS.includes(component.component) && component.component !== 'ShadDialog' && isDisabled && !isLoading;
  const innerWidgetClassName = [
    'canvas-component',
    inCanvas && `_tooljet-${component?.component} _tooljet-${component?.name}`,
    isDisabledOrLoading && 'disabled',
    isUi2Disabled && 'ui2-disabled',
    userCssClass,
  ]
    .filter(Boolean)
    .join(' ');

  const innerWidget = (
    <div
      style={{
        height: '100%',
        padding: resolvedStyles?.padding == 'none' ? '0px' : `${BOX_PADDING}px`, //chart and image has a padding property other than container padding
      }}
      className={innerWidgetClassName}
      data-cy={`draggable-widget-${componentName}`}
    >
      <TrackedSuspense fallback={null}>
        {!ComponentToRender ? (
          <UnavailableWidget />
        ) : (
          <ComponentToRender
            id={id}
            key={key}
            {...obj}
            currentLayout={currentLayout}
            boxFit={boxFit}
            boxStretch={boxStretch}
            setExposedVariable={setExposedVariable}
            setExposedVariables={setExposedVariables}
            height={widgetHeight - 4}
            width={widgetWidth}
            parentId={parentId}
            fireEvent={fireEventWrapper}
            validate={validate}
            resetComponent={resetComponent}
            resetExposedVariables={resetExposedVariables}
            onComponentClick={onComponentClick}
            darkMode={darkMode}
            componentName={componentName}
            componentCount={componentCount}
            dataCy={`${componentName}`}
            currentMode={currentMode}
            subContainerIndex={subContainerIndex}
            componentType={componentType}
            {...(selfScopesTooltip && {
              tooltipProps: { content: userTooltipContent, format: userTooltipFormat, show: hasUserTooltip },
            })}
          />
        )}
      </TrackedSuspense>
    </div>
  );

  // On-canvas tooltip uses the new rich-content WidgetTooltip (plainText / markdown / html).
  // The off-canvas case (component-picker preview) keeps using OverlayTrigger because that
  // tooltip surfaces the widget's *description*, not user-authored content.
  if (inCanvas) {
    return (
      <FallbackBoundary
        variant="inline"
        label={componentName}
        location={`Component ${componentName}`}
        canRetry
        canReport={currentMode === 'edit'}
        darkMode={darkMode}
        resetKeys={[id]}
        widgetType={componentType}
      >
        <WidgetTooltipScope>
          {selfScopesTooltip ? (
            innerWidget
          ) : (
            <WidgetTooltip
              content={userTooltipContent}
              format={userTooltipFormat}
              show={hasUserTooltip}
              darkMode={darkMode}
            >
              {innerWidget}
            </WidgetTooltip>
          )}
        </WidgetTooltipScope>
      </FallbackBoundary>
    );
  }

  return (
    <FallbackBoundary
      variant="inline"
      label={componentName}
      location={`Component ${componentName}`}
      canRetry
      canReport={currentMode === 'edit'}
      darkMode={darkMode}
      resetKeys={[id]}
      widgetType={componentType}
    >
      <OverlayTrigger
        placement="top"
        delay={{ show: 500, hide: 0 }}
        overlay={(props) =>
          renderTooltip({
            props: { ...props, style: { ...props.style, whiteSpace: 'pre-wrap' } },
            text: `${t(`widget.${component?.name}.description`, component?.description)}`,
          })
        }
      >
        {innerWidget}
      </OverlayTrigger>
    </FallbackBoundary>
  );
};

RenderWidget.displayName = 'RenderWidget';

export default memo(RenderWidget);
