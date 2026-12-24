/* eslint-disable import/no-unresolved */
import React, { useContext, useEffect, useMemo, useRef } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import { keymap, EditorView } from '@codemirror/view';
import { completionKeymap, acceptCompletion, completionStatus } from '@codemirror/autocomplete';
import _ from 'lodash';
import cx from 'classnames';
import { getCodeTheme } from './codeTheme';
import ErrorBoundary from '@/_ui/ErrorBoundary';
import CodeHinter from './CodeHinter';
import { PreviewBox } from './PreviewBox';
import useStore from '@/AppBuilder/_stores/store';
import { shallow } from 'zustand/shallow';
import { search, searchKeymap, searchPanelOpen } from '@codemirror/search';
import { handleSearchPanel } from './SearchBox';
import { codeSearchHighlight } from './codeSearchHighlight';
import { useQueryPanelKeyHooks } from './useQueryPanelKeyHooks';
import { CodeHinterBtns } from './CodehinterOverlayTriggers';
import { ScopedVariablesContext } from './ScopedVariablesContext';
import { useStableCallback } from '@/AppBuilder/_hooks/useStableCallback';
import { useCodeHinterExtensions, useLegacyCodeHinter } from './extensions';
import { findBindings } from './extensions/bindings';
import { CodeEditorDocumentContext } from './codeEditorDocument';

const lineWrappingExtension = EditorView.lineWrapping;

// Hoisted to module scope so their identity never changes: anything fed into the
// CodeMirror `extensions` prop must stay referentially stable, otherwise
// react-codemirror dispatches a reconfigure on every render, which permanently
// grows style-mod's shared stylesheet and degrades the whole session.
const staticCustomKeyMaps = [
  ...defaultKeymap.filter((keyBinding) => keyBinding.key !== 'Mod-Enter'), // Remove default keybinding for Mod-Enter
  ...completionKeymap,
  ...searchKeymap,
];
const searchExtension = search({
  createPanel: handleSearchPanel,
});

const MultiLineCodeEditor = (props) => {
  const {
    darkMode,
    height,
    initialValue,
    lang,
    className,
    onChange,
    componentName,
    lineNumbers,
    placeholder,
    hideSuggestion,
    portalProps,
    showPreview,
    paramLabel = '',
    delayOnChange = true, // Added this prop to immediately update the onBlurUpdate callback
    readOnly = false,
    editable = true,
    usePortalEditor = true, // honoured the same way as in SingleLineCodeEditor
    renderCopilot,
    setCodeEditorView,
    onInputChange, // Added this prop to immediately handle value changes
    foldGutter = true, // controls the left gray bar
    componentId,
    queryId,
    fieldKey = props.paramName ||
      (props.cyLabel?.includes('transformation') ? 'transformation' : lang === 'sql' ? 'query' : 'code'),
  } = props;
  const editorRef = useRef(null);
  const [ruleDiagnostics, setRuleDiagnostics] = React.useState([]);
  const [previewVisible, setPreviewVisible] = React.useState(false);
  const [completionOpen, setCompletionOpen] = React.useState(false);
  // Only JavaScript and SQL editors get the new card; any other language keeps the old preview with its old list.
  const legacyPreview = useLegacyCodeHinter(lang) || !['javascript', 'jsx', 'sql'].includes(lang);

  const replaceIdsWithName = useStore((state) => state.replaceIdsWithName, shallow);
  const wrapperRef = useRef(null);
  // Scoped variables (e.g. `app` in the All apps hide expression) resolve the preview; the shared
  // extensions hook reads the same context for suggestions.
  const scopedVariables = useContext(ScopedVariablesContext);
  const ownerDocument = useContext(CodeEditorDocumentContext) ?? document;
  const isInsideQueryPane = !!ownerDocument.querySelector('.code-hinter-wrapper')?.closest('.query-details');
  const codeHinterExtensions = useCodeHinterExtensions({
    mode: lang === 'sql' ? 'binding' : 'code',
    layout: 'multiline',
    lang,
    componentId,
    queryId,
    fieldKey,
    onDiagnostics: setRuleDiagnostics,
    moduleId: props.moduleId,
    wrapperRef,
  });

  const currentValueRef = useRef(initialValue);

  const [editorView, setEditorView] = React.useState(null);

  const [isSearchPanelOpen, setIsSearchPanelOpen] = React.useState(false);
  const { queryPanelKeybindings } = useQueryPanelKeyHooks(onChange, currentValueRef, 'multiline');

  // Add state for tracking autocomplete visibility
  const [showSuggestions, setShowSuggestions] = React.useState(true);
  const currentLineObserverRef = useRef(null);
  const isObserverTriggeredRef = useRef(false);

  // Intersection observer to detect when current line goes out of view
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.intersectionRatio < 1) {
          setShowSuggestions(false);
          isObserverTriggeredRef.current = true;
          // Close autocomplete dropdown by dispatching a selection change
          if (editorView) {
            editorView.dispatch({
              selection: editorView.state.selection,
            });
          }
        } else {
          setShowSuggestions(true);
          isObserverTriggeredRef.current = false;
        }
      },
      { root: null, threshold: [1] }
    );

    currentLineObserverRef.current = observer;

    return () => {
      if (currentLineObserverRef.current) {
        currentLineObserverRef.current.disconnect();
      }
    };
  }, [editorView]);

  const handleChange = useStableCallback((val) => {
    currentValueRef.current = val;
    onInputChange && onInputChange(val);
  });

  const handleOnBlur = (event) => {
    if (!event.relatedTarget?.closest?.('.multiline-previewbox-wrapper')) setPreviewVisible(false);
    if (!delayOnChange) return onChange(currentValueRef.current);
    setTimeout(() => {
      onChange(currentValueRef.current);
    }, 100);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  };

  const heightInPx = typeof height === 'string' && height?.includes('px') ? height : `${height}px`;

  const theme = getCodeTheme(darkMode);

  const setupConfig = useMemo(
    () => ({
      lineNumbers: lineNumbers ?? true,
      syntaxHighlighting: true,
      bracketMatching: true,
      foldGutter: foldGutter,
      highlightActiveLine: false,
      autocompletion: hideSuggestion ?? true,
      highlightActiveLineGutter: false,
      defaultKeymap: false,
      completionKeymap: true,
      searchKeymap: false,
    }),
    [lineNumbers, foldGutter, hideSuggestion]
  );

  const customTabKeymap = useMemo(
    () =>
      keymap.of([
        {
          key: 'Tab',
          run: (view) => {
            if (completionStatus(view.state)) {
              return acceptCompletion(view);
            }

            const button = wrapperRef.current?.querySelector(
              '.codehinter-compact-card button:not([disabled]), .codehinter-compact-card summary'
            );
            if (button) {
              button.focus();
              return true;
            }
            const { state } = view;
            const { selection } = state;
            const { anchor } = selection.main;
            const tabSize = 2;

            view.dispatch({
              changes: { from: anchor, insert: ' '.repeat(tabSize) },
              selection: { anchor: anchor + tabSize },
            });
            return true;
          },
        },
        ...queryPanelKeybindings,
      ]),
    [queryPanelKeybindings]
  );

  const editorExtensions = useMemo(
    () => [
      ...codeHinterExtensions,
      lineWrappingExtension,
      searchExtension,
      codeSearchHighlight,
      customTabKeymap,
      keymap.of(staticCustomKeyMaps),
    ],
    [codeHinterExtensions, customTabKeymap]
  );

  const { handleTogglePopupExapand, isOpen, setIsOpen, forceUpdate } = portalProps;
  let cyLabel = paramLabel ? paramLabel.toLowerCase().trim().replace(/\s+/g, '-') : props.cyLabel;

  const initialValueWithReplacedIds = useMemo(() => {
    if (
      typeof initialValue === 'string' &&
      (initialValue?.includes('components') || initialValue?.includes('queries'))
    ) {
      return replaceIdsWithName(initialValue);
    }
    return initialValue;
  }, [initialValue, replaceIdsWithName]);

  // @uiw/react-codemirror annotates external value-prop changes with ExternalChange
  // and skips calling onChange to avoid echoing. This means currentValueRef stays stale
  // when the value is set programmatically (e.g. AI-generated code). Sync it here so
  // that handleOnBlur propagates the correct value when the user clicks Run.
  useEffect(() => {
    currentValueRef.current = initialValueWithReplacedIds ?? '';
  }, [initialValueWithReplacedIds]);

  function updateCurrentLineObserver(editorView) {
    if (!editorView || !editorView?.view?.dom) return;
    const cursorPos = editorView.state.selection.main.head;
    const line = editorView.state.doc.lineAt(cursorPos);
    const lineNumber = line.number;
    const cmLines = editorView.view.dom.querySelectorAll('.cm-line');
    const currentLineDiv = cmLines[lineNumber - 1] || null;

    // Update intersection observer to watch the current line
    if (currentLineObserverRef.current && currentLineDiv && !isObserverTriggeredRef.current) {
      currentLineObserverRef.current.disconnect();
      currentLineObserverRef.current.observe(currentLineDiv);
    }
  }

  // `onUpdate` is part of react-codemirror's reconfigure-effect dependencies, so it
  // must keep a stable identity.
  const handleEditorUpdate = useStableCallback((view) => {
    setIsSearchPanelOpen(searchPanelOpen(view.state));
    setCompletionOpen(completionStatus(view.state) === 'active');
    updateCurrentLineObserver(view);
  });

  const onAiSuggestionAccept = (newValue) => {
    currentValueRef.current = newValue;
    onChange(newValue);
  };

  const copilotBtnSlot = renderCopilot?.({ darkMode, language: lang, editorRef, onAiSuggestionAccept });

  return (
    <div
      className={`code-hinter-wrapper position-relative ${isInsideQueryPane ? 'code-editor-query-panel' : ''}`}
      style={{ width: '100%' }}
      ref={wrapperRef}
    >
      <div className={`${className} ${darkMode && 'cm-codehinter-dark-themed'}`}>
        <CodeHinterBtns view={editorView} isPanelOpen={isSearchPanelOpen} copilotBtnSlot={copilotBtnSlot} />

        {/* The portal renders into document.body, so it escapes any parent `inert` wrapper.
            Callers that must stay uneditable opt out here. */}
        {usePortalEditor && (
          <CodeHinter.PopupIcon
            callback={handleTogglePopupExapand}
            icon="portal-open"
            tip="Pop out code editor into a new window"
            isMultiEditor={true}
            isQueryManager={isInsideQueryPane}
            position={{ height: height }}
          />
        )}

        <CodeHinter.Portal
          isCopilotEnabled={false}
          isOpen={isOpen}
          callback={setIsOpen}
          componentName={componentName}
          key={componentName}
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
            <div className="codehinter-container w-100 " data-cy={`${cyLabel}-input-field`} style={{ height: '100%' }}>
              <CodeMirror
                ref={editorRef}
                value={initialValueWithReplacedIds}
                placeholder={placeholder}
                height={heightInPx}
                minHeight={heightInPx}
                {...(isInsideQueryPane ? { maxHeight: '100%' } : {})}
                width="100%"
                theme={theme}
                extensions={editorExtensions}
                onChange={handleChange}
                onBlur={handleOnBlur}
                onFocus={() => setPreviewVisible(true)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && !completionOpen) setPreviewVisible(false);
                }}
                basicSetup={setupConfig}
                style={{
                  overflowY: 'auto',
                }}
                className={cx('codehinter-multi-line-input', {
                  'code-editor-query-panel': isInsideQueryPane,
                  'has-overlay-controls': !isSearchPanelOpen || Boolean(copilotBtnSlot),
                  'border-danger': !legacyPreview && ruleDiagnostics.some(({ level }) => level === 'error'),
                })}
                indentWithTab={false}
                readOnly={readOnly}
                editable={editable} //for transformations in query manager
                onCreateEditor={(view) => {
                  setEditorView(view);
                  if (setCodeEditorView) {
                    setCodeEditorView(view);
                  }
                }}
                onUpdate={handleEditorUpdate}
              />
            </div>
            {(legacyPreview
              ? showPreview
              : previewVisible &&
                !completionOpen &&
                (ruleDiagnostics.length > 0 ||
                  (showPreview &&
                    typeof currentValueRef.current === 'string' &&
                    findBindings(currentValueRef.current).length > 0))) && (
              <div
                className="multiline-previewbox-wrapper"
                onBlur={(event) => {
                  if (
                    !event.currentTarget.contains(event.relatedTarget) &&
                    !editorView?.dom.contains(event.relatedTarget)
                  ) {
                    setPreviewVisible(false);
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    editorView?.focus();
                    setPreviewVisible(false);
                  }
                }}
              >
                <PreviewBox
                  currentValue={currentValueRef.current}
                  customVariables={scopedVariables ?? undefined}
                  compact={!legacyPreview}
                  ruleDiagnostics={ruleDiagnostics}
                  editorView={editorView}
                  mode={lang === 'sql' ? 'binding' : 'code'}
                  queryId={queryId}
                  moduleId={props.moduleId}
                  validationSchema={null}
                  setErrorStateActive={() => null}
                  componentId={null}
                  setErrorMessage={() => null}
                />
              </div>
            )}
          </ErrorBoundary>
        </CodeHinter.Portal>
      </div>
    </div>
  );
};

export default MultiLineCodeEditor;
