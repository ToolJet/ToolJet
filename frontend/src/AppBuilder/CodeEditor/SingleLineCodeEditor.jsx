/* eslint-disable import/no-unresolved */
import React, { useEffect, useMemo, useRef, useState, useContext } from 'react';
import { PreviewBox } from './PreviewBox';
import { ToolTip } from '@/AppBuilder/RightSideBar/Inspector/Elements/Components/ToolTip';
import { useTranslation } from 'react-i18next';
import { camelCase, isEmpty, noop, get } from 'lodash';
import CodeMirror from '@uiw/react-codemirror';
import { completionKeymap, completionStatus, acceptCompletion, startCompletion } from '@codemirror/autocomplete';
import { defaultKeymap } from '@codemirror/commands';
import { keymap, EditorView } from '@codemirror/view';
import FxButton from '../CodeBuilder/Elements/FxButton';
import cx from 'classnames';
import { DynamicFxTypeRenderer } from './DynamicFxTypeRenderer';
import { isInsideParent, resolveReferences } from './utils';
import { getCodeTheme } from './codeTheme';
import ErrorBoundary from '@/_ui/ErrorBoundary';
import CodeHinter from './CodeHinter';
import useStore from '@/AppBuilder/_stores/store';
import { shallow } from 'zustand/shallow';
import { getCssVarValue } from '@/AppBuilder/Widgets/utils';
import { useModuleContext } from '@/AppBuilder/_contexts/ModuleContext';
import { useQueryPanelKeyHooks } from './useQueryPanelKeyHooks';
import Icon from '@/_ui/Icon/solidIcons/index';
import { TableColumnContext } from '@/AppBuilder/RightSideBar/Inspector/Components/Table/ColumnManager/TableColumnContext';
import { ScopedVariablesContext } from './ScopedVariablesContext';
import { useStableCallback } from '@/AppBuilder/_hooks/useStableCallback';
import { useCodeHinterExtensions, useLegacyCodeHinter } from './extensions';
import { findBindings } from './extensions/bindings';
import { CHOICE_FIELDS, holdsExpression } from './heldExpression';
import { codeSearchHighlight } from './codeSearchHighlight';

// Hoisted to module scope so their identity never changes: anything fed into the
// CodeMirror `extensions` prop must stay referentially stable, otherwise
// react-codemirror dispatches a reconfigure on every render, which permanently
// grows style-mod's shared stylesheet and degrades the whole session.
const staticCustomKeyMaps = [
  ...defaultKeymap.filter((keyBinding) => keyBinding.key !== 'Mod-Enter'), // Remove default keybinding for Mod-Enter
  ...completionKeymap,
];

const SingleLineCodeEditor = ({ componentName, fieldMeta = {}, componentId, moduleId: moduleIdProp, ...restProps }) => {
  const { moduleId: contextModuleId } = useModuleContext();
  const moduleId = moduleIdProp || contextModuleId;
  const { initialValue, onChange, enablePreview = true, portalProps, paramName } = restProps;
  const { validation = {} } = fieldMeta;
  const [showPreview, setShowPreview] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [currentValue, setCurrentValue] = useState('');
  const [errorStateActive, setErrorStateActive] = useState(false);
  const [ruleDiagnostics, setRuleDiagnostics] = useState([]);
  const [completionOpen, setCompletionOpen] = useState(false);
  const [previewEditor, setPreviewEditor] = useState(null);
  const legacyPreview = useLegacyCodeHinter(restProps.lang);
  const previewCardId = React.useId();
  const [cursorInsidePreview, setCursorInsidePreview] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(true);
  const validationFn = restProps?.validationFn;
  const baseCustomVariables = useStore((state) => {
    if (!componentId) return {};
    const componentDef = state.getComponentDefinition(componentId, moduleId);
    const parentId = componentDef?.component?.parent;
    if (!parentId) return {};
    // Walk up the ancestor chain to find the nearest ListView/Kanban, since
    // customResolvables is keyed by the subcontainer's UUID — not by intermediate
    // containers (e.g., text → Container → ListView needs to find the ListView).
    const nearestAncestorId = state.findNearestSubcontainerAncestor(parentId, moduleId);
    if (!nearestAncestorId) return {};
    const customResolvables = state.resolvedStore.modules[moduleId]?.customResolvables || {};
    return customResolvables[nearestAncestorId]?.[0] || {};
  }, shallow);

  // Table column context: inject cellValue/rowData for preview resolution
  const tableColumnContext = useContext(TableColumnContext);
  const tableCurrentData = useStore((state) => {
    if (!tableColumnContext?.tableId) return null;
    return state.resolvedStore.modules[moduleId]?.exposedValues?.components?.[tableColumnContext.tableId]?.currentData;
  }, shallow);

  const scopedVariables = useContext(ScopedVariablesContext);

  const customVariables = useMemo(() => {
    const withScoped = scopedVariables ? { ...baseCustomVariables, ...scopedVariables } : baseCustomVariables;
    if (!Array.isArray(tableCurrentData) || tableCurrentData.length === 0) {
      return tableColumnContext?.tableId ? { ...withScoped, rowData: undefined, cellValue: undefined } : withScoped;
    }
    const firstRow = tableCurrentData[0];
    return {
      ...withScoped,
      rowData: firstRow,
      cellValue: tableColumnContext?.columnKey != null ? firstRow?.[tableColumnContext.columnKey] : undefined,
    };
  }, [
    baseCustomVariables,
    scopedVariables,
    tableCurrentData,
    tableColumnContext?.columnKey,
    tableColumnContext?.tableId,
  ]);

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.intersectionRatio < 1) {
          setShowPreview(false);
          setShowSuggestions(false);
        } else {
          setShowSuggestions(true);
        }
      },
      { root: null, threshold: [1] } // Fires when any part of the element is out of view
    );

    if (wrapperRef.current) {
      observer.observe(wrapperRef.current);
    }

    return () => {
      if (wrapperRef.current) {
        observer.unobserve(wrapperRef.current);
      }
    };
  }, []);

  const isPreviewFocused = useRef(false);
  const wrapperRef = useRef(null);

  const isInsideQueryManager = useMemo(
    () => isInsideParent(wrapperRef?.current, 'query-manager'),
    [wrapperRef?.current]
  );
  // The Query library card's Cancel/Create query sit right under its inputs; a preview below would cover them (QL-11).
  const previewAbove = useMemo(
    () => isInsideParent(wrapperRef?.current, 'library-consumer-picker'),
    [wrapperRef?.current]
  );

  const [wrapperWidth, setWrapperWidth] = useState(0);
  const [_wrapperHeight, setWrapperHeight] = useState(0);
  const [overlayKey, setOverlayKey] = useState(0);

  useEffect(() => {
    if (!wrapperRef.current || !isInsideQueryManager) return;
    setWrapperWidth(wrapperRef.current.clientWidth);
    setWrapperHeight(wrapperRef.current.clientHeight);
    const observer = new window.ResizeObserver(() => {
      setWrapperWidth(wrapperRef.current?.clientWidth || 0);
      const newHeight = wrapperRef.current?.clientHeight || 0;
      setWrapperHeight((prev) => {
        if (prev !== newHeight) {
          setOverlayKey((k) => k + 1);
        }
        return newHeight;
      });
    });
    observer.observe(wrapperRef.current);
    return () => observer.disconnect();
  }, [isInsideQueryManager]);

  const replaceIdsWithName = useStore((state) => state.replaceIdsWithName, shallow);
  let newInitialValue = initialValue;
  if (typeof initialValue === 'number' || typeof initialValue === 'boolean') {
    // A code field can receive a raw scalar from a non-UI writer (MCP, REST API, app import). The editor
    // only renders strings (the typeof guard in the effect below bails on anything else), so a raw
    // number/boolean would otherwise render blank — coerce it to its string form so the value shows.
    newInitialValue = String(initialValue);
  } else if (
    typeof initialValue === 'string' &&
    (initialValue?.includes('components') || initialValue?.includes('queries'))
  ) {
    newInitialValue = replaceIdsWithName(initialValue);
  }

  // const customVariables = variablesExposedForPreview?.[componentId] ?? {};

  useEffect(() => {
    if (typeof newInitialValue !== 'string') return;

    // const [valid, _error] = !isEmpty(validation)
    //   ? resolveReferences(newInitialValue, validation, customVariables)
    //   : [true, null];

    //!TODO use the updated new resolver
    const [valid, _error] =
      !isEmpty(validation) || validationFn
        ? resolveReferences(newInitialValue, validation, customVariables, validationFn)
        : [true, null];

    setErrorStateActive(!valid);

    setCurrentValue(newInitialValue);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [componentName, newInitialValue, validationFn]);

  useEffect(() => {
    if (legacyPreview || !isFocused || (!validationFn && isEmpty(validation)) || findBindings(currentValue).length > 0)
      return;
    const [valid] = resolveReferences(currentValue, validation, customVariables, validationFn);
    setErrorStateActive(!valid);
  }, [currentValue, customVariables, isFocused, legacyPreview, validation, validationFn]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      const target = event.target;
      const inOwnPreview = target.closest?.('.codehinter-preview-popover')?.id === previewCardId;
      if (cursorInsidePreview || inOwnPreview || portalProps?.isOpen || target.closest?.('.cm-tooltip-autocomplete')) {
        return;
      }

      if (wrapperRef.current && isFocused && !wrapperRef.current.contains(event.target)) {
        isPreviewFocused.current = false;
        setIsFocused(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wrapperRef, isFocused, isPreviewFocused, currentValue, portalProps?.isOpen, cursorInsidePreview, previewCardId]);

  const isWorkspaceVariable =
    typeof currentValue === 'string' && (currentValue.includes('%%client') || currentValue.includes('%%server'));

  const previewRef = useRef(null);
  const fullScreenPreviewRef = useRef(null);

  return (
    <div
      ref={wrapperRef}
      className="code-hinter-wrapper position-relative"
      style={{ width: '100%', height: restProps?.lang === 'jsx' && '320px' }}
    >
      <PreviewBox.Container
        previewRef={previewRef}
        {...(isInsideQueryManager && { wrapperWidth: wrapperWidth })}
        overlayKey={overlayKey}
        isInsideQueryManager={isInsideQueryManager}
        previewAbove={previewAbove}
        showPreview={showPreview}
        setShowPreview={setShowPreview}
        compact={!legacyPreview}
        previewCardId={previewCardId}
        completionOpen={completionOpen}
        ruleDiagnostics={legacyPreview ? [] : ruleDiagnostics}
        editorView={previewEditor}
        queryId={restProps.queryId}
        moduleId={moduleId}
        customVariables={customVariables}
        enablePreview={enablePreview}
        currentValue={currentValue}
        isFocused={isFocused}
        setIsFocused={setIsFocused}
        setCursorInsidePreview={setCursorInsidePreview}
        componentName={componentName}
        validationSchema={validation}
        setErrorStateActive={setErrorStateActive}
        ignoreValidation={restProps?.ignoreValidation || isEmpty(validation)}
        componentId={componentId ?? null}
        fieldMeta={fieldMeta}
        paramName={paramName}
        isWorkspaceVariable={isWorkspaceVariable}
        errorStateActive={errorStateActive}
        previewPlacement={
          restProps?.previewPlacement ?? (restProps?.cyLabel === 'canvas-bg-colour' ? 'top' : 'left-start')
        }
        isPortalOpen={restProps?.portalProps?.isOpen}
        validationFn={validationFn}
        onAiSuggestionAccept={(newValue) => {
          setCurrentValue(newValue);
          onChange(newValue);
        }}
      >
        <div className="code-editor-basic-wrapper d-flex">
          <div className="codehinter-container w-100">
            <SingleLineCodeEditor.Editor
              previewRef={previewRef}
              fullScreenPreviewRef={fullScreenPreviewRef}
              currentValue={currentValue}
              setCurrentValue={setCurrentValue}
              isFocused={isFocused}
              setFocus={setIsFocused}
              fieldMeta={fieldMeta}
              onBlurUpdate={onChange}
              error={errorStateActive || (!legacyPreview && ruleDiagnostics.some(({ level }) => level === 'error'))}
              onDiagnostics={setRuleDiagnostics}
              onCompletionChange={setCompletionOpen}
              enhancedPreview={!legacyPreview}
              completionOpen={completionOpen}
              previewCardId={!legacyPreview ? previewCardId : undefined}
              onViewReady={setPreviewEditor}
              rowValues={customVariables}
              fieldKey={paramName || restProps.cyLabel}
              cyLabel={restProps.cyLabel}
              portalProps={portalProps}
              componentName={componentName}
              setShowPreview={setShowPreview}
              showPreview={showPreview}
              wrapperRef={wrapperRef}
              hintsAbove={previewAbove}
              showSuggestions={showSuggestions}
              cursorInsidePreview={cursorInsidePreview}
              moduleId={moduleId}
              componentId={componentId}
              {...restProps}
            />
          </div>
        </div>
      </PreviewBox.Container>
    </div>
  );
};

const EditorInput = ({
  currentValue,
  setCurrentValue,
  setFocus,
  fieldMeta,
  onBlurUpdate,
  placeholder = '',
  error,
  cyLabel = '',
  componentName,
  usePortalEditor = true,
  renderPreview,
  portalProps,
  lang,
  isFocused,
  componentId,
  queryId,
  fieldKey,
  rowValues,
  onDiagnostics,
  onCompletionChange,
  enhancedPreview,
  completionOpen,
  previewCardId,
  onViewReady,
  type,
  delayOnChange = true, // Added this prop to immediately update the onBlurUpdate callback
  paramLabel = '',
  disabled = false,
  previewRef,
  fullScreenPreviewRef,
  setShowPreview,
  onInputChange,
  wrapperRef,
  hintsAbove = false,
  showSuggestions,
  setCodeEditorView = null, // Function to set the CodeMirror view
  cursorInsidePreview = false,
  moduleId = 'canvas',
}) => {
  const { handleTogglePopupExapand, isOpen, setIsOpen, forceUpdate } = portalProps;
  const [codeMirrorView, setCodeMirrorView] = useState(undefined);
  const { queryPanelKeybindings } = useQueryPanelKeyHooks(onBlurUpdate, currentValue, 'singleline');
  const codeHinterExtensions = useCodeHinterExtensions({
    mode: 'binding',
    lang,
    componentId,
    moduleId,
    fieldMeta,
    queryId,
    fieldKey,
    rowValues,
    onDiagnostics,
    wrapperRef,
    showSuggestions,
  });

  const handleTabKey = useStableCallback((view) => {
    if (completionStatus(view.state)) {
      return acceptCompletion(view);
    }
    const card = previewCardId ? view.dom.ownerDocument.getElementById(previewCardId) : null;
    const button = card?.querySelector('button:not([disabled]), summary');
    if (button) {
      button.focus();
      return true;
    }
    if (isOpen) {
      const { state } = view;
      const { selection } = state;
      const { anchor } = selection.main;
      const tabSize = 2;

      view?.dispatch({
        changes: { from: anchor, insert: ' '.repeat(tabSize) },
        selection: { anchor: anchor + tabSize },
      });
      return true;
    }
  });

  const customTabKeymap = useMemo(
    () => keymap.of([{ key: 'Tab', run: handleTabKey }, ...queryPanelKeybindings]),
    [handleTabKey, queryPanelKeybindings]
  );

  const handleOnChange = React.useCallback((val) => {
    setCurrentValue(val);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleEditorChange = useStableCallback((val) => {
    setFirstTimeFocus(false);
    handleOnChange(val);
    onInputChange && onInputChange(val);
  });

  const handleOnBlur = (event) => {
    if (!enhancedPreview) {
      if (!cursorInsidePreview) setShowPreview(false);
    } else if (
      !cursorInsidePreview &&
      !event.relatedTarget?.closest?.('.codehinter-preview-popover, .fix-with-ai-popover')
    ) {
      setShowPreview(false);
      setFocus(false);
    }

    if (!delayOnChange) {
      setFirstTimeFocus(false);
      return onBlurUpdate(currentValue);
    }
    setTimeout(() => {
      setFirstTimeFocus(false);
      onBlurUpdate(currentValue);
    }, 0);
  };

  const darkMode = localStorage.getItem('darkMode') === 'true';
  const theme = getCodeTheme(darkMode);

  // when full screen editor is closed, show the preview box
  useEffect(() => {
    if (isFocused && !isOpen) {
      setShowPreview(true);
    }
  }, [isOpen, isFocused]);

  const [firstTimeFocus, setFirstTimeFocus] = useState(false);
  const currentEditorHeightRef = useRef(null);
  const isInsideQueryPane = !!currentEditorHeightRef?.current?.closest('.query-details');
  const showLineNumbers = lang == 'jsx' || type === 'extendedSingleLine' || false;

  const editorExtensions = useMemo(
    () => [
      ...codeHinterExtensions,
      ...(showSuggestions ? [keymap.of(staticCustomKeyMaps), customTabKeymap] : []),
      // Wrapping lets CodeMirror paint one selection rectangle per visual row.
      EditorView.lineWrapping,
      codeSearchHighlight,
    ],
    [codeHinterExtensions, showSuggestions, customTabKeymap]
  );

  const basicSetupConfig = useMemo(
    () => ({
      lineNumbers: showLineNumbers,
      syntaxHighlighting: true,
      bracketMatching: true,
      foldGutter: false,
      highlightActiveLine: false,
      autocompletion: true,
      defaultKeymap: false,
      completionKeymap: true,
      searchKeymap: false,
    }),
    [showLineNumbers]
  );

  const customClassNames = cx('codehinter-input single-line-codehinter-input', {
    'border-danger': error,
    focused: isFocused,
    'focus-box-shadow-active': firstTimeFocus,
    'widget-code-editor': componentId,
    'disabled-pointerevents': disabled,
    'code-editor-query-panel': isInsideQueryPane,
    'show-line-numbers': showLineNumbers,
  });

  const handleFocus = () => {
    setFirstTimeFocus(true);
    if (!enhancedPreview) {
      setTimeout(() => setFocus(true), 50);
      return;
    }
    setFocus(true);
    if (!isOpen) setShowPreview(true);
  };

  const handleViewUpdate = useStableCallback(({ state }) => {
    onCompletionChange?.(completionStatus(state) === 'active');
  });

  // in query panel we are allowing code editor to have dynamic height, this observer is to show/hide preview box based on the visibility of the editor
  useEffect(() => {
    if (!isInsideQueryPane) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && isFocused) {
          setShowPreview(true);
        } else {
          setShowPreview(false);
        }
      },
      {
        root: document.querySelector('.query-details'),
        threshold: 0.01,
      }
    );
    if (currentEditorHeightRef.current) {
      observer.observe(currentEditorHeightRef.current);
    }

    return () => {
      if (currentEditorHeightRef.current) {
        observer.unobserve(currentEditorHeightRef.current);
      }
    };
  }, [isInsideQueryPane, isFocused]);

  cyLabel = paramLabel?.trim() ? paramLabel.trim().toLowerCase().replace(/\s+/g, '-') : cyLabel;

  return (
    <div
      ref={currentEditorHeightRef}
      className={`cm-codehinter ${darkMode && 'cm-codehinter-dark-themed'} ${disabled ? 'disabled-cursor' : ''}`}
      data-cy={`${cyLabel}-input-field`}
    >
      {/* sticky element to position the preview box correctly on top without flowing out of container */}
      {usePortalEditor && (
        <CodeHinter.PopupIcon
          callback={handleTogglePopupExapand}
          icon="portal-open"
          tip="Pop out code editor into a new window"
          position={currentEditorHeightRef?.current?.getBoundingClientRect()}
          isQueryManager={isInsideQueryPane}
        />
      )}
      <CodeHinter.Portal
        isCopilotEnabled={false}
        isOpen={isOpen}
        callback={setIsOpen}
        componentName={componentName}
        key={componentName}
        customComponent={renderPreview}
        forceUpdate={forceUpdate}
        optionalProps={{ styles: { height: 300 }, cls: '' }}
        darkMode={darkMode}
        selectors={{ className: 'preview-block-portal' }}
        dragResizePortal={true}
        callgpt={null}
        onPortalDimensionsChange={portalProps?.onPortalDimensionsChange}
        canRefresh={portalProps?.canRefresh}
      >
        <ErrorBoundary>
          <div
            style={{
              position: 'relative',
              top: 0,
              left: 0,
              width: '100%',
              height: '100%',
            }}
            className="check-here"
            ref={isOpen ? fullScreenPreviewRef : previewRef}
          >
            <CodeMirror
              onCreateEditor={(view) => {
                setCodeMirrorView(view);
                onViewReady?.(view);
                if (setCodeEditorView) {
                  setCodeEditorView(view);
                }
              }}
              value={currentValue}
              placeholder={placeholder}
              height={isInsideQueryPane ? '100%' : showLineNumbers ? '400px' : '100%'}
              width="100%"
              extensions={editorExtensions}
              onChange={handleEditorChange}
              basicSetup={basicSetupConfig}
              onFocus={enhancedPreview ? handleFocus : undefined}
              onMouseDown={handleFocus}
              onBlur={handleOnBlur}
              onUpdate={enhancedPreview ? handleViewUpdate : undefined}
              className={customClassNames}
              theme={theme}
              indentWithTab={false}
              readOnly={disabled}
              onKeyDown={(event) => {
                if (enhancedPreview && event.key === 'Escape' && !completionOpen) setShowPreview(false);
                if (event.key === 'Backspace' && codeMirrorView) startCompletion(codeMirrorView);
              }}
            />
          </div>
        </ErrorBoundary>
      </CodeHinter.Portal>
    </div>
  );
};

const DynamicEditorBridge = (props) => {
  const {
    initialValue,
    type,
    fxActive,
    paramType = 'code',
    paramLabel,
    paramName,
    fieldMeta,
    darkMode,
    className,
    onFxPress = noop,
    onChange,
    styleDefinition,
    component,
    onVisibilityChange,
    isEventManagerParam = false,
    iconVisibility,
    componentId,
  } = props;
  const { fieldActions, ...propsForEditor } = props;

  const [forceCodeBox, setForceCodeBox] = React.useState(fxActive);
  // A choice field whose stored value is an expression (not a literal such as {{true}} or {{'text'}}) shows it in code,
  // even when fx is off or the field is a fixed choice: its control could only show what it resolves to, as if that
  // were the choice made (a Button Variant bound to a slider said "Default" while the button was red). It stays in code
  // while it is drawn, so editing it into a literal does not swap the editor away mid-edit; on a field with fx, turning
  // fx off shows the control.
  const heldExpression = CHOICE_FIELDS.includes(paramType) && holdsExpression(initialValue);
  const [heldCode, setHeldCode] = React.useState(heldExpression);
  const [controlChosen, setControlChosen] = React.useState(false);
  if (heldExpression && !heldCode && !controlChosen) setHeldCode(true);
  const codeShow = paramType === 'code' || forceCodeBox || heldCode;
  const HIDDEN_CODE_HINTER_LABELS = ['Table data', 'Column data', 'Text Format', 'Slider type'];
  const [segmentedFullRow, setSegmentedFullRow] = React.useState(false);
  const { isFxNotRequired, newLine: explicitNewLine = false, section = '' } = fieldMeta;
  const newLine = explicitNewLine || (paramType === 'switch' && segmentedFullRow);
  const isDeprecated = section === 'deprecated';
  const { t } = useTranslation();
  const replaceIdsWithName = useStore((state) => state.replaceIdsWithName, shallow);
  let newInitialValue = initialValue,
    shouldResolve = true;
  // This is to handle the case when the initial value is a string and contains components or queries
  // and we need to replace the ids with names
  // but we don't want to resolve the references as it needs to be displayed as it is
  if (paramName === 'generateFormFrom' || paramName === 'dataSourceSelector') {
    if (
      typeof initialValue === 'string' &&
      (initialValue?.includes('components') || initialValue?.includes('queries'))
    ) {
      newInitialValue = replaceIdsWithName(initialValue);
      shouldResolve = false;
    }
  }
  const [_, error, value] =
    type === 'fxEditor' ? (shouldResolve ? resolveReferences(newInitialValue) : [false, '', newInitialValue]) : [];
  // See note at the data-cy derivation below: trim before the truthiness check
  // so a whitespace-only paramLabel (showLabel:false fields) falls back to the
  // explicit props.cyLabel instead of yielding "-input-field".
  let cyLabel = paramLabel && paramLabel.trim() ? paramLabel.toLowerCase().trim().replace(/\s+/g, '-') : props.cyLabel;

  useEffect(() => {
    setForceCodeBox(fxActive);
  }, [component, fxActive]);

  let modifiedValue = initialValue;
  if (paramType === 'colorSwatches' && typeof initialValue === 'string' && initialValue?.includes('var(')) {
    modifiedValue = getCssVarValue(document.documentElement, initialValue);
  }

  const renderFx = () => {
    if (paramType === 'query' || !(paramLabel !== 'Type' && isFxNotRequired === undefined)) {
      return null;
    }

    return (
      <div
        className={`col-auto pt-0 fx-common fx-button-container ${
          (isEventManagerParam || codeShow) && 'show-fx-button-container'
        } ${paramType === 'slider' ? 'slider-fx-button-container' : ''}`}
      >
        <FxButton
          active={codeShow}
          onPress={() => {
            if (codeShow) {
              setForceCodeBox(false);
              setHeldCode(false);
              setControlChosen(true);
              onFxPress(false);
              if (paramType === 'colorSwatches') {
                onChange(modifiedValue);
              }
            } else {
              setForceCodeBox(true);
              setControlChosen(false);
              onFxPress(true);
            }
          }}
          dataCy={cyLabel}
        />
      </div>
    );
  };

  const fxClass = isEventManagerParam ? 'justify-content-start' : 'justify-content-end';

  const renderedLabel = () => {
    return (
      <>
        {paramLabel !== ' ' && !HIDDEN_CODE_HINTER_LABELS.includes(paramLabel) && (
          <div
            className={`field ${paramType === 'slider' ? 'slider-code-editor-label' : ''} ${className}`}
            data-cy={`${cyLabel}-widget-parameter-label`}
          >
            <ToolTip
              label={t(`widget.commonProperties.${camelCase(paramLabel)}`, paramLabel)}
              meta={fieldMeta}
              labelClass={`tj-text-xsm color-slate12 ${codeShow ? 'mb-2' : 'mb-0'} ${
                darkMode && 'color-whitish-darkmode'
              }`}
            />
            {isDeprecated && (
              <span className={'list-item-deprecated-column-type'}>
                <Icon name={'warning'} height={14} width={14} fill="#DB4324" />
              </span>
            )}
          </div>
        )}
      </>
    );
  };

  const renderDynamicFx = () => {
    if (codeShow) return null;
    return (
      <DynamicFxTypeRenderer
        value={!error ? value : ''}
        onChange={onChange}
        paramName={paramName}
        paramLabel={paramLabel}
        paramType={paramType}
        forceCodeBox={() => {
          setForceCodeBox(true);
          onFxPress(true);
        }}
        meta={fieldMeta}
        onLayoutChange={setSegmentedFullRow}
        cyLabel={cyLabel}
        styleDefinition={styleDefinition}
        component={component}
        onVisibilityChange={onVisibilityChange}
        iconVisibility={iconVisibility}
        componentId={componentId}
        darkMode={darkMode}
      />
    );
  };

  return (
    <div className={cx({ 'codeShow-active': codeShow }, 'wrapper-div-code-editor')} data-param={paramName}>
      <div className={cx('d-flex align-items-center justify-content-between code-flex-wrapper')}>
        {renderedLabel()}
        <div className={`${(paramType ?? 'code') === 'code' ? 'd-none' : ''} flex-grow-1`}>
          <div style={{ marginBottom: codeShow ? '0.5rem' : '0px' }} className={`d-flex align-items-center ${fxClass}`}>
            {fieldActions && <div className="fx-button-container show-on-focus-within">{fieldActions}</div>}
            {renderFx()}
          </div>
        </div>
        {!newLine && renderDynamicFx()}
      </div>
      {newLine && renderDynamicFx()}
      {codeShow && (
        <div className={`row custom-row`} style={{ display: codeShow ? 'flex' : 'none' }}>
          <div className={`col code-hinter-col`}>
            <div className="d-flex">
              <SingleLineCodeEditor {...propsForEditor} initialValue={modifiedValue} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

SingleLineCodeEditor.Editor = EditorInput;
SingleLineCodeEditor.EditorBridge = DynamicEditorBridge;

export default SingleLineCodeEditor;
