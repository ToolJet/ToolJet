import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import useStore from '@/AppBuilder/_stores/store';
import LoaderJs from '@/ToolJetUI/Loader/Loader';
import { shallow } from 'zustand/shallow';
import { cn } from '@/lib/utils';
import { useBatchedUpdateEffectArray } from '@/_hooks/useBatchedUpdateEffectArray';
import { useDynamicHeight } from '@/_hooks/useDynamicHeight';
import { isContentSized } from '@/AppBuilder/_helpers/dynamicHeightPolicy';
import { useHeightObserver } from '@/_hooks/useHeightObserver';
import type { LibraryManifest } from '@/AppBuilder/types/libraryComponent.types';
import { canFitContent, holdsComponentsInPlace, holdsComponentsInPopup } from '@/AppBuilder/_helpers/sdkComponentTypes';
import InlineLibraryComponent, { holdStoreWrites } from './InlineLibraryComponent';
import LibrarySlotCanvas from './LibrarySlotCanvas';
import { usePackHost, useRowTemplates } from './usePackHost';
import { typedPackProps } from './packPropertyTypes';
import { checkedColorStyles } from './packStyleColors';
import { createActionRegistry, isActionRegistrySettled, whenActionRegistered } from './actionRegistry';
import { setSdkActionReadiness } from '@/AppBuilder/_utils/sdkActionReadiness';
import type { LibraryRuntime } from './inlineRuntime';
import useThemeAccess from '@/AppBuilder/_hooks/useThemeAccess';
import { baseTheme } from '@/AppBuilder/_stores/utils';
import { canUseTheme } from '@/AppBuilder/_utils/themeAccess';
import { FrameLibraryComponent } from '@/AppBuilder/_helpers/codeModeHooks';
import { RIGHT_SIDE_BAR_TAB } from '@/AppBuilder/RightSideBar/rightSidebarConstants';

const Loader = LoaderJs as React.ComponentType<any>;

// Styles the host widget applies itself; every other style key is the bundle's (ToolJet.useStyleX).
const HOST_STYLE_KEYS = new Set(['boxShadow']);
// The host's standard properties: the component reads them through ToolJet.useControlState, never as its own props.
const HOST_PROPERTY_KEYS = ['visibility', 'collapseWhenHidden', 'loadingState', 'disabledState', 'dynamicHeight'];

// How long an action called before the component registers it waits for it: a slow network's bundle load, not forever.
const ACTION_WAIT_MS = 15000;

/** What a host widget (LibraryComponent, PackComponent) resolved its instance to draw. */
export interface SdkComponentSource {
  /** Changes whenever a different bundle or component is drawn: the component remounts and its exposed variables reset. */
  key: string;
  /** Shared by every instance drawing from the same bundle, so it is evaluated once. */
  cacheKey: string;
  frameKey?: string;
  bundleUrl: string;
  cssUrl: string;
  componentName: string;
  manifest: LibraryManifest | null;
  runtime: LibraryRuntime;
  isDevBuild?: boolean;
}

interface SdkComponentHostProps {
  id: string;
  properties: Record<string, any>;
  styles: Record<string, any>;
  darkMode: boolean;
  height: number;
  setExposedVariable: (key: string, value: unknown) => void;
  setExposedVariables: (variables: Record<string, unknown>) => void;
  resetExposedVariables?: () => void;
  fireEvent: (event: string, options?: Record<string, unknown>) => void;
  dataCy: string;
  /** null while the instance doesn't yet know what to draw: the Slot placeholder shows. */
  source: SdkComponentSource | null;
  /** With no source: what to draw is still loading (a pack before the pack list arrives), so an empty box of the
      widget's size shows instead of the Slot placeholder. */
  pending?: boolean;
  /** The instance's own meta properties (which library or pack it draws), never passed to the component. */
  metaKeys: string[];
  /** Kept from being used (an expired plan): hidden when viewed, dimmed and inert in the editor. */
  blocked?: boolean;
  /** Drawn under the box in the editor (the dev-preview badge). */
  badge?: React.ReactNode;
  /** The built-in pack drawn (PackComponent): its props reach the component as the types its manifest declares. */
  pack?: string;
  /** It can never be drawn (a pack this release doesn't ship): an action called on it does not wait for it. */
  unavailable?: boolean;
  [hostProp: string]: any;
}

/* Draws a component built with the custom-component SDK: inline (a shadow root sharing the app's React, see
   inlineRuntime.ts) or in the sandboxed iframe shell. The host widget around it only decides which bundle and component.

   Iframe: opaque origin, no parent DOM/cookie access, postMessage only:
   shell → ready → we send load {bundleUrl, cssUrl, componentName}
   props change → we send props
   shell → stateChange/event → setExposedVariable / fireEvent
*/

// A component's slots that hold components, read from the store (their canvases are `<id>-<slot>`), so they are known
// without the component's code. A popup's body and a list's rows are left out: the component's code draws those (a
// closed dialog shows nothing, rows repeat one template).
export const slotsHoldingComponents = (
  childrenByParent: Record<string, string[]> | undefined,
  id: string,
  slots: { name: string; kind?: string }[] | undefined
): string[] => {
  const prefix = `${id}-`;
  const drawnByCode = new Set(
    (slots ?? []).filter((slot) => slot.kind === 'popup' || slot.kind === 'rows').map((slot) => slot.name)
  );
  const mapping = childrenByParent ?? {};
  return Object.keys(mapping)
    .filter((parent) => parent.startsWith(prefix) && mapping[parent]?.length > 0)
    .map((parent) => parent.slice(prefix.length))
    .filter((name) => !drawnByCode.has(name));
};

const SdkComponentHost = ({
  id,
  properties = {},
  styles = {},
  darkMode,
  height,
  setExposedVariable,
  setExposedVariables,
  resetExposedVariables,
  fireEvent,
  dataCy,
  source,
  pending = false,
  metaKeys,
  blocked = false,
  badge = null,
  pack,
  unavailable = false,
  ...hostProps
}: SdkComponentHostProps) => {
  const safeHeight = Math.max(height ?? 0, 0);
  const componentName = source?.componentName;

  // Mirrors every other widget's setVisibility/setLoading CSA — local state, flippable
  // imperatively via the action, independent of the properties bindings WidgetWrapper reads.
  const isCodePage = properties.codePage === true || properties.codePage === 'true';
  const resolvedVisibility = isCodePage ? true : (properties.visibility ?? true);
  const resolvedLoading = isCodePage ? false : (properties.loadingState ?? false);

  const resolvedDisabled = properties.disabledState === true;
  const [exposedVariablesTemporaryState, setExposedVariablesTemporaryState] = useState({
    isVisible: resolvedVisibility,
    isLoading: resolvedLoading,
    isDisabled: resolvedDisabled,
  });

  const updateExposedVariablesState = (key: string, value: boolean) => {
    setExposedVariablesTemporaryState((prevState) => ({
      ...prevState,
      [key]: value,
    }));
  };

  // Shared by the mount effect and the identity-reset effect below, so both declare
  // the same static exposed variables. Reads resolvedVisibility/resolvedLoading, not
  // exposedVariablesTemporaryState, to avoid a same-commit stale-state read.
  const buildStaticExposedVariables = () => ({
    isVisible: resolvedVisibility,
    isLoading: resolvedLoading,
    setVisibility: async function (value: unknown) {
      setExposedVariable('isVisible', !!value);
      updateExposedVariablesState('isVisible', !!value);
    },
    setLoading: async function (value: unknown) {
      setExposedVariable('isLoading', !!value);
      updateExposedVariablesState('isLoading', !!value);
    },
    isDisabled: resolvedDisabled,
    setDisable: async function (value: unknown) {
      setExposedVariable('isDisabled', !!value);
      updateExposedVariablesState('isDisabled', !!value);
    },
  });

  useEffect(() => {
    setExposedVariables(buildStaticExposedVariables());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Property bindings changing after mount — batched into one effect instead of
  // one useEffect per property (see useBatchedUpdateEffectArray).
  useBatchedUpdateEffectArray([
    {
      dep: resolvedVisibility,
      sideEffect: () => {
        setExposedVariable('isVisible', resolvedVisibility);
        updateExposedVariablesState('isVisible', resolvedVisibility);
      },
    },
    {
      dep: resolvedLoading,
      sideEffect: () => {
        setExposedVariable('isLoading', resolvedLoading);
        updateExposedVariablesState('isLoading', resolvedLoading);
      },
    },
    {
      dep: resolvedDisabled,
      sideEffect: () => {
        setExposedVariable('isDisabled', resolvedDisabled);
        updateExposedVariablesState('isDisabled', resolvedDisabled);
      },
    },
  ]);

  const currentMode = useStore((state: any) => state.modeStore?.modules?.canvas?.currentMode ?? 'view');
  // In the editor a press on a part that drags itself (a Kanban card) is kept from the canvas so it moves the card, not
  // the widget; it selects the widget as the canvas would have, and opens its Inspector as a click does (QA item 24).
  const selectOnInnerPress = useCallback(() => {
    const state = useStore.getState() as any;
    if (state.selectedComponents?.length !== 1 || state.selectedComponents[0] !== id) state.setSelectedComponents([id]);
    state.setActiveRightSideBarTab(RIGHT_SIDE_BAR_TAB.CONFIGURATION);
    state.setRightSidebarOpen(true);
  }, [id]);

  // A dev-bundle push, or switching to a different bundle or component export, can remove/rename a `useStateX`
  // variable or an action; setExposedVariable is additive-only (nothing else ever deletes a key from currentState),
  // so a removed variable's last value or a stale action would otherwise linger forever. Reset whenever what is
  // drawn changes.
  const isFirstRender = useRef(true);
  const sourceKey = source?.key;

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    resetExposedVariables?.();
    // Re-declare right after the (synchronous) reset, same effect, so ordering is guaranteed.
    setExposedVariables(buildStaticExposedVariables());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceKey, resetExposedVariables, setExposedVariables, setExposedVariable]);

  const configured = !!source;
  // A code page has its own frame, whichever runtime the instance's other library components use.
  const isInline = source?.runtime !== 'iframe' || isCodePage;
  // Inline mode: ToolJet.useAction handlers register here directly, no postMessage round trip.
  const [inlineActions] = useState(createActionRegistry);

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [shellReady, setShellReady] = useState(false);
  const pendingInvocations = useRef(
    new Map<number, { resolve: (value: unknown) => void; reject: (reason: Error) => void }>()
  );
  const invocationSeq = useRef(0);

  const manifest = source?.manifest ?? null;
  const manifestComponent = componentName ? manifest?.components?.[componentName] : undefined;
  // The slots that hold components: should the component's code fail to load, they are drawn under its failure note,
  // so the components in them stay on the canvas (QA item 19).
  const fallbackSlotNames = useStore(
    (state: any) => slotsHoldingComponents(state.containerChildrenMapping, id, manifestComponent?.slots),
    shallow
  );

  // Row-scoped props (ToolJet.useRowResolver) keep their {{rowData...}} / {{cellValue}} templates for the component.
  const { overrides: rowTemplates, markRowScoped } = useRowTemplates({ id, properties, manifestComponent });

  // A hidden prop (no Inspector field) still at its manifest sample was saved by a drop that stamped every prop, not
  // set by the app: leaving it unset lets the component start from its own value. A Rocket Number Input, Slider or
  // Rating otherwise kept its sample (1, 50, 4) over an emptied Default value after a reload. An app that set the
  // prop to anything else (a pack's earlier name for it) still sets it.
  const hiddenSamples = useMemo(
    () =>
      new Map(
        (manifestComponent?.props ?? [])
          .filter((prop) => prop.inspector === 'hidden' && prop.default !== undefined)
          .map((prop) => [prop.name, JSON.stringify(prop.default)])
      ),
    [manifestComponent]
  );
  const isHiddenSample = (key: string, value: unknown) => {
    const sample = hiddenSamples.get(key);
    if (sample === undefined) return false;
    try {
      return JSON.stringify(value) === sample;
    } catch {
      return false;
    }
  };

  // The component's own props = everything the Inspector sets minus the host's keys. A built-in pack's props are each
  // the type its manifest declares (packPropertyTypes.ts), as a native widget's are; row templates stay templates.
  const { componentProps, propertyErrors } = useMemo(() => {
    const hostKeys = new Set([...metaKeys, ...HOST_PROPERTY_KEYS]);
    const own = Object.fromEntries(
      Object.entries(properties).filter(([k, v]) => !hostKeys.has(k) && !isHiddenSample(k, v))
    );
    const typed =
      pack && componentName
        ? typedPackProps(pack, componentName, manifestComponent?.props, own, new Set(Object.keys(rowTemplates ?? {})))
        : { props: own, errors: [] as ReturnType<typeof typedPackProps>['errors'] };
    return { componentProps: { ...typed.props, ...rowTemplates }, propertyErrors: typed.errors };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [properties, rowTemplates, hiddenSamples, pack, componentName, manifestComponent, metaKeys.join('|')]);

  // Inspector Styles-tab values for the bundle — passed as styles, never set as exposed variables. A colour style the
  // browser can't read is left out, so the component draws its default (packStyleColors.ts).
  const { componentStyles, styleErrors } = useMemo(() => {
    const checked = checkedColorStyles(
      manifestComponent?.styles,
      Object.fromEntries(Object.entries(styles).filter(([k]) => !HOST_STYLE_KEYS.has(k)))
    );
    return { componentStyles: checked.styles, styleErrors: checked.errors };
  }, [styles, manifestComponent]);

  // A value a property or style could not take is reported in the debugger, as a native widget's is; once per value.
  const loggedErrors = useRef('');
  useEffect(() => {
    const errors = [
      ...propertyErrors.map((error) => ({ error, target: 'Component Property' })),
      ...styleErrors.map((error) => ({ error, target: 'Component Style' })),
    ];
    const signature = JSON.stringify(errors.map(({ error, target }) => [target, error.property, error.message]));
    if (signature === loggedErrors.current) return;
    loggedErrors.current = signature;
    if (!errors.length) return;
    const state = useStore.getState() as any;
    const name = state.getComponentDefinition?.(id, hostProps.moduleId ?? 'canvas')?.component?.name ?? id;
    errors.forEach(({ error, target }) =>
      state.debugger?.log?.({
        type: 'component',
        kind: 'component',
        key: `${name} - ${error.label}`,
        componentId: id,
        strace: 'page_level',
        message: error.message,
        status: true,
        error: {
          resolvedProperty: { [error.property]: error.value },
          effectiveProperty: { [error.property]: error.effective },
          componentId: id,
        },
        errorTarget: target,
        logLevel: 'error',
        timestamp: new Date().toISOString(),
      })
    );
  }, [propertyErrors, styleErrors, id, hostProps.moduleId]);

  // Sends a message from this parent widget down into the widget's iframe.
  const postToShell = (msg: Record<string, unknown>) => iframeRef.current?.contentWindow?.postMessage(msg, '*');

  const runInline = (name: string, handler: ((...args: unknown[]) => unknown) | undefined, args: unknown[]) => {
    if (!handler) console.warn(`[invokeAction] no handler registered for action "${name}".`);
    return handler?.(...(args ?? []));
  };
  // An action called before the component has registered it (its bundle still loading, as on a page's On page load)
  // runs once it does, rather than doing nothing. Any other call runs as it always has: on the next microtask.
  const invokeInline = (name: string, args: unknown[]) => {
    const handler = inlineActions.get(name);
    if (handler || isActionRegistrySettled(inlineActions))
      return Promise.resolve().then(() => runInline(name, handler, args));
    return whenActionRegistered(inlineActions, name, ACTION_WAIT_MS).then((found) => runInline(name, found, args));
  };

  const invokeInShell = (msg: Record<string, unknown>) => {
    const id = ++invocationSeq.current;
    return new Promise((resolve, reject) => {
      pendingInvocations.current.set(id, { resolve, reject });
      postToShell({ ...msg, id });
    });
  };

  const rejectAllPending = (reason: string) => {
    pendingInvocations.current.forEach(({ reject }) => reject(new Error(reason)));
    pendingInvocations.current.clear();
  };

  // Latest render values, readable from the stable message listener below.
  const latest = useRef<Record<string, any>>({});
  latest.current = { source, componentProps, componentStyles };

  useEffect(() => {
    // Handles a message sent up from the widget's iframe (ready/stateChange/event/actionResult/error).
    const handleMessageFromShell = (e: MessageEvent) => {
      if (e.source !== iframeRef.current?.contentWindow) return;
      const { type, key, value, name, message } = e.data ?? {};
      if (type === 'ready') {
        rejectAllPending('component reloaded before the action completed');
        setShellReady(true);
        const { source: current, componentProps, componentStyles } = latest.current;
        if (current) {
          postToShell({
            type: 'load',
            bundleUrl: current.bundleUrl,
            cssUrl: current.cssUrl,
            componentName: current.componentName,
          });
          postToShell({ type: 'props', data: componentProps, styles: componentStyles });
        }
      }
      if (type === 'stateChange') setExposedVariable(key, value);
      if (type === 'event') fireEvent(name, { isCustomComponentEvent: true });
      if (type === 'actionResult') {
        const pending = pendingInvocations.current.get(e.data.id);
        if (pending) {
          pendingInvocations.current.delete(e.data.id);
          if (e.data.error) pending.reject(new Error(e.data.error));
          else pending.resolve(e.data.result);
        }
      }
      if (type === 'error') {
        console.error(`[LibraryComponent] ${message}`);
      }
    };
    window.addEventListener('message', handleMessageFromShell);
    return () => window.removeEventListener('message', handleMessageFromShell);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setExposedVariable, fireEvent]);

  useEffect(() => {
    setShellReady(false);
  }, [sourceKey]);

  const manifestActions = manifestComponent?.actions;

  // Every widget of a page gets its manifest in the same commit: their action writes are held and go out together
  // (holdStoreWrites), released by the effect below once the actions are written.
  const actionsHold = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    if (!configured || !manifestActions?.length) return undefined;
    const release = holdStoreWrites();
    const fallback = setTimeout(release, 0);
    actionsHold.current = release;
    return () => {
      clearTimeout(fallback);
      release();
    };
  }, [configured, manifestActions]);

  useEffect(() => {
    if (!configured || !manifestActions?.length) return;
    // One store update for all of the component's actions: one per action re-ran every widget's store selectors, and
    // the manifest arrives after the page's first commit, outside any batch (a page of 100 Ant fields made ~370).
    setExposedVariables(
      Object.fromEntries(
        manifestActions.map((a) => [
          a.name,
          (...args: unknown[]) =>
            isInline ? invokeInline(a.name, args) : invokeInShell({ type: 'invokeAction', name: a.name, args }),
        ])
      )
    );
    actionsHold.current?.();
    actionsHold.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configured, manifestActions, setExposedVariables]);

  // Whether an action called on it can run yet (sdkActionReadiness): loading until its manifest is read, then the
  // actions it exposes (above, in an earlier effect of the same commit); cleared when it unmounts.
  // Each mounted instance reports on its own (a List view row is one).
  const readinessModuleId = hostProps.moduleId ?? 'canvas';
  const [readinessOwner] = useState(() => ({}));
  const manifestRead = configured && !!manifest;
  useEffect(() => {
    setSdkActionReadiness(
      readinessModuleId,
      id,
      manifestRead || unavailable
        ? { status: 'ready', actions: new Set(manifestRead ? (manifestActions ?? []).map((a) => a.name) : []) }
        : { status: 'loading' },
      readinessOwner
    );
  }, [readinessModuleId, id, manifestRead, manifestActions, unavailable, readinessOwner]);
  useEffect(
    () => () => setSdkActionReadiness(readinessModuleId, id, null, readinessOwner),
    [readinessModuleId, id, readinessOwner]
  );

  useEffect(
    () => () => {
      rejectAllPending('component was removed before the action completed');
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useEffect(() => {
    if (!shellReady) return;
    postToShell({ type: 'props', data: componentProps, styles: componentStyles });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shellReady, componentProps, componentStyles]);

  // Dynamic height (in the editor as in a released app): the component draws at its content's height and the box follows it. One that
  // holds components in place (a Card, Tabs) fits around them: its drop areas take their components' height
  // (LibrarySlotCanvas) and it never draws shorter than its box, as a native Container. Before, a pack container kept
  // its drawn height and its components scrolled inside it (QA: Dynamic height did nothing on pack containers).
  // A height the component gives a drop area (an accordion section's, a dialog body's) becomes its minimum
  // (inlineRuntime dropAreaStyle), and a list's rows grow with their components (usePackHost).
  const fitsDynamicHeight = isInline && isContentSized(properties.dynamicHeight);
  const fit = fitsDynamicHeight && canFitContent(manifestComponent);
  const fitsSlots = fitsDynamicHeight && holdsComponentsInPlace(manifestComponent);
  // A dialog's body grows with its components, as a native Modal's does; the widget's own box (its trigger) keeps its size.
  const fitsPopups = fitsDynamicHeight && holdsComponentsInPopup(manifestComponent);

  // Slot drop areas exist only inline: the iframe shell has no way to host ToolJet components.
  // PKB-43: fallbackWidth lets a slot in a hidden tab/panel mount at load, as a native Tabs' bodies do.
  const renderSlot = (slotName: string) => (
    <LibrarySlotCanvas
      id={`${id}-${slotName}`}
      darkMode={darkMode}
      fitContent={fitsSlots}
      currentLayout={hostProps.currentLayout}
      fallbackWidth={hostProps.width}
    />
  );
  // A popup's drop area (a dialog's body) is drawn in the popup, outside the widget's box.
  const renderPopupSlot = (slotName: string) => (
    <LibrarySlotCanvas
      id={`${id}-${slotName}`}
      darkMode={darkMode}
      fitContent={fitsPopups}
      currentLayout={hostProps.currentLayout}
    />
  );

  // Pack contract v2: the control state, validation, fitted height, list rows and popup drop areas.
  const isLoading = !isCodePage && !!exposedVariablesTemporaryState.isLoading;
  const isShown = isCodePage || !!exposedVariablesTemporaryState.isVisible;
  // "own": the component draws its loading look from useControlState().loading, so the host draws no overlay and a
  // loading component is not also drawn disabled.
  const ownLoading = isInline && manifestComponent?.loading === 'own';
  const isDisabled = !!exposedVariablesTemporaryState.isDisabled;
  const { host, light, popupSlotNames, exposeVariable, fireHostEvent } = usePackHost(
    { id, darkMode, setExposedVariable, fireEvent, height, ...hostProps },
    {
      disabled: isDisabled || (isLoading && !ownLoading),
      loading: isLoading,
      rowsEnabled: isInline && !!manifestComponent?.slots?.some?.((slot) => slot.kind === 'rows'),
      // What the row's components call their row besides {{listItem}}: a kanban card's {{cardData}}, as UI 2.0's.
      rowVariable: manifestComponent?.slots?.find?.((slot) => slot.kind === 'rows')?.variable,
      fit,
      fitDropAreas: fitsSlots || fitsPopups,
      visibility: isShown,
      // A field (a validation section) takes part in a Form's clearForm.
      formField: !!manifestComponent?.validation,
      markRowScoped,
      // A pack component's own Required property (PasswordInput, NumberInput) sets isMandatory, as Mandatory does.
      required: isInline && properties.required === true,
    }
  );
  // In an Equal heights row the box is stretched to the tallest sibling; a fitted component fills it.
  const stretch = fit && !!hostProps.boxStretch;
  // A pack in its own design system (themeMode "own": Ant, MUI) takes the app theme only once one is chosen; with no
  // theme (the store fills in baseTheme: no id, no basic flag), the basic theme, or a theme the plan cannot use (the
  // app then draws the basic colours), it keeps its stock look. Others (shadcn) always follow the app theme.
  const themeAccess = useThemeAccess();
  const themeApplied = useStore((state: any) => {
    const theme = state.globalSettings?.theme;
    if (!theme || theme === baseTheme || !theme.id || theme.isBasic || theme.is_basic) return false;
    // Until the license has loaded (access undefined) the chosen theme is trusted: a licensed app flipped from stock to
    // themed after mount, and its charts swapped palette mid-animation.
    return canUseTheme(theme, themeAccess === undefined ? true : themeAccess);
  });
  const themed = (manifest as any)?.themeMode !== 'own' || themeApplied;
  const fitRef = useRef(null);
  // A pack component draws in its shadow root after the host's first measure (and again whenever its content
  // changes), so the fitted height is measured again on every content resize, as UI 2.0's widgets do (useAutoHeight).
  // Without it a page shown again from cache kept the first, near-empty height and the widgets below rode up over it.
  const contentResized = useHeightObserver(fitRef, fit);
  const fitValue = useMemo(() => ({ properties, contentResized }), [properties, contentResized]);
  useDynamicHeight({
    isDynamicHeightEnabled: fit,
    id,
    height,
    value: fitValue,
    currentLayout: hostProps.currentLayout,
    width: hostProps.width,
    visibility: isShown,
    subContainerIndex: hostProps.subContainerIndex,
  });

  if (blocked && currentMode === 'view') {
    return <></>;
  }

  if (!source && pending) {
    return (
      <div
        data-cy={dataCy}
        aria-busy="true"
        className="tw-w-full"
        style={{ height: safeHeight, display: isShown ? 'block' : 'none' }}
      />
    );
  }

  if (!source) {
    return (
      <div
        data-cy={dataCy}
        // tw-relative anchors the dev badge
        className="tw-relative tw-items-center tw-justify-center tw-border tw-border-dashed tw-border-border-accent-strong tw-rounded tw-text-base tw-text-text-accent"
        // display stays inline: toggled by isVisible at runtime, and jsdom's toHaveStyle
        // (used in tests) only sees inline styles, not compiled Tailwind CSS.
        style={{
          background: 'color-mix(in srgb, var(--cc-primary-brand) 8%, transparent)',
          height: safeHeight,
          display: isShown ? 'flex' : 'none',
        }}
      >
        Slot
        {badge}
      </div>
    );
  }

  return (
    <div
      className={cn('tw-relative tw-w-full', {
        'tw-opacity-50 tw-pointer-events-none': blocked && currentMode === 'edit',
      })}
      style={{
        height: fit ? (stretch ? '100%' : 'auto') : safeHeight,
        display: isShown ? 'block' : 'none',
      }}
      // While loading or disabled the component stays mounted (what was typed, selected or scrolled is kept) and
      // takes no input; loading shows a spinner over it, unless the component draws its own loading look.
      {...(isLoading || isDisabled ? { inert: '' } : {})}
    >
      {isLoading && isInline && !ownLoading ? (
        <div className="tw-absolute tw-inset-0 tw-z-10 tw-flex tw-items-center tw-justify-center tw-bg-[color:color-mix(in_srgb,var(--cc-surface1-surface)_60%,transparent)]">
          <Loader width="16" absolute={false} />
        </div>
      ) : null}
      {isLoading && !isInline ? (
        <div className="tw-flex tw-items-center tw-justify-center tw-h-full">
          <Loader width="16" absolute={false} />
        </div>
      ) : isInline && (properties.codePage === true || properties.codePage === 'true') ? (
        <FrameLibraryComponent
          key={source.frameKey ?? source.key}
          bundleUrl={source.bundleUrl}
          cssUrl={source.cssUrl}
          cacheKey={source.cacheKey}
          isDevBuild={!!source.isDevBuild}
          componentName={source.componentName}
          componentProps={componentProps}
          componentStyles={componentStyles}
          setExposedVariable={exposeVariable}
          fireEvent={fireHostEvent}
          actions={inlineActions}
          host={host}
          darkMode={darkMode}
          dataCy={dataCy}
          eventNames={manifestComponent?.events?.map((event) => event.name)}
        />
      ) : isInline ? (
        <InlineLibraryComponent
          key={source.key}
          bundleUrl={source.bundleUrl}
          cssUrl={source.cssUrl}
          cacheKey={source.cacheKey}
          isDevBuild={!!source.isDevBuild}
          componentName={source.componentName}
          componentProps={componentProps}
          componentStyles={componentStyles}
          renderSlot={renderSlot}
          setExposedVariable={exposeVariable}
          fireEvent={fireHostEvent}
          actions={inlineActions}
          boxShadow={styles.boxShadow}
          dataCy={dataCy}
          host={host}
          fit={fit}
          stretch={stretch}
          reserveHeight={height}
          floorHeight={fitsSlots && !stretch ? safeHeight : undefined}
          themed={themed}
          darkMode={darkMode}
          hostRef={fitRef}
          light={light}
          popupSlotNames={popupSlotNames}
          renderPopupSlot={renderPopupSlot}
          onInnerPress={currentMode === 'edit' ? selectOnInnerPress : undefined}
          fallbackSlotNames={fallbackSlotNames}
        />
      ) : (
        <iframe
          key={source.key}
          ref={iframeRef}
          src="/assets/custom-components/shell.html"
          title={source.componentName}
          data-cy={dataCy}
          // Opaque origin: uploaded/dev-pushed bundle JS gets no window.parent DOM access and no
          // shared cookies/storage — only the postMessage channel above. Do NOT add allow-same-origin.
          sandbox="allow-scripts"
          className="tw-w-full tw-h-full tw-border-0 tw-block"
          style={{ boxShadow: styles.boxShadow }}
        />
      )}
      {badge}
    </div>
  );
};

export default SdkComponentHost;
