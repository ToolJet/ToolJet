import { useContext, useMemo, type RefObject } from 'react';
import { autocompletion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { javascript, javascriptLanguage } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { sass, sassCompletionSource } from '@codemirror/lang-sass';
import { sql } from '@codemirror/lang-sql';
import type { Extension } from '@codemirror/state';
import { removeNestedDoubleCurlyBraces } from '@/_helpers/utils';
import { createReferencesLookup } from '@/_stores/utils';
import useWorkflowStore from '@/_stores/workflowStore';
import { useModuleContext } from '@/AppBuilder/_contexts/ModuleContext';
import { useStableCallback } from '@/AppBuilder/_hooks/useStableCallback';
import useStore from '@/AppBuilder/_stores/store';
import { CodeHinterContext } from '@/AppBuilder/CodeBuilder/CodeHinterContext';
import { TableColumnContext } from '@/AppBuilder/RightSideBar/Inspector/Components/Table/ColumnManager/TableColumnContext';
import { compareCompletionsToday, getAutocompletion, getSuggestionsForMultiLine } from '../autocompleteExtensionConfig';
import { CodeEditorDocumentContext, getTooltipExtension } from '../codeEditorDocument';
import { completionLabelTooltip } from '../completionLabelTooltip';
import { ScopedVariablesContext, scopedVariableHints } from '../ScopedVariablesContext';
import { isInsideParent } from '../utils';
import { codeHinterLinter } from './diagnostics';
import { buildFieldContext } from './fieldContext';
import { argumentHints } from './argumentHints';
import { codeHinterHoverCard } from './hoverCard';
import { codeHinterCompletionSource, suggestionChrome, suggestionOptions } from './suggestions';
import type { CodeHinterDiagnostic } from './types';

const languages = {
  javascript: javascript(),
  jsx: javascript({ jsx: true }),
  python: python(),
  sql: sql(),
  css: sass(),
};

type HookInput = {
  mode: 'binding' | 'code';
  lang?: string;
  layout?: 'singleline' | 'multiline';
  componentId?: string;
  queryId?: string;
  fieldKey?: string;
  rowValues?: Record<string, unknown>;
  onDiagnostics?: (diagnostics: CodeHinterDiagnostic[]) => void;
  moduleId?: string;
  fieldMeta?: { validation?: { schema?: { type?: string } } };
  wrapperRef?: RefObject<HTMLElement>;
  showSuggestions?: boolean;
};

export function useLegacyCodeHinter(lang?: string): boolean {
  const workflow = useWorkflowStore((state) =>
    Boolean(state.suggestions?.appHints?.length || state.suggestions?.jsHints?.length)
  );
  return workflow || lang === 'python' || lang === 'css' || lang === 'sass';
}

export function useCodeHinterExtensions({
  mode,
  lang,
  layout = mode === 'binding' ? 'singleline' : 'multiline',
  componentId,
  queryId,
  fieldKey,
  rowValues,
  onDiagnostics,
  moduleId,
  fieldMeta,
  wrapperRef,
  showSuggestions = true,
}: HookInput): Extension[] {
  const { moduleId: contextModuleId, isModuleMode, isModuleEditor } = useModuleContext();
  const activeModuleId = moduleId || contextModuleId || 'canvas';
  const tableId = useContext(TableColumnContext)?.tableId;
  const codeHinterContext = useContext(CodeHinterContext);
  const scopedVariables = useContext(ScopedVariablesContext);
  const ownerDocument = useContext(CodeEditorDocumentContext) ?? document;
  const { suggestionList: paramHints } = createReferencesLookup(codeHinterContext, true);
  const singleLine = layout === 'singleline';
  const supported = !useLegacyCodeHinter(lang) && (mode === 'binding' || lang === 'javascript' || lang === 'jsx');
  const getContext = useStableCallback(() =>
    buildFieldContext({
      mode,
      lang,
      moduleId: activeModuleId,
      isModule: isModuleMode || isModuleEditor,
      componentId,
      queryId: queryId ?? codeHinterContext.queryId,
      fieldKey,
      parameters: codeHinterContext.parameters,
      rowValues,
      // Names that exist only around this field: scoped variables, and a Query Library query's `input`.
      scopedValues: { ...scopedVariables, ...(codeHinterContext.input && { input: codeHinterContext.input }) },
      queryManager: isInsideParent(wrapperRef?.current, 'query-manager'),
    })
  );
  const notify = useStableCallback((diagnostics: CodeHinterDiagnostic[]) => onDiagnostics?.(diagnostics));
  const features = useMemo(
    () =>
      supported
        ? [
            codeHinterLinter(getContext, notify),
            codeHinterHoverCard(getContext),
            ...(mode === 'code' ? [argumentHints(getContext)] : []),
          ]
        : [],
    [supported, getContext, notify, mode]
  );
  const source = useMemo(() => codeHinterCompletionSource(getContext, ownerDocument), [getContext, ownerDocument]);

  const completeLegacy = useStableCallback((context: CompletionContext): CompletionResult | null => {
    const { getSuggestions, getServerSideGlobalResolveSuggestions, getContextHints, getTableColumnContextHints } =
      useStore.getState();
    const workflowSuggestions = useWorkflowStore.getState().suggestions;
    const hasWorkflowSuggestions =
      workflowSuggestions?.appHints?.length > 0 || workflowSuggestions?.jsHints?.length > 0;
    const hints = hasWorkflowSuggestions ? workflowSuggestions : getSuggestions();
    const serverHints = getServerSideGlobalResolveSuggestions(isInsideParent(wrapperRef?.current, 'query-manager'));
    const contextHints = componentId ? getContextHints(componentId, activeModuleId) : [];
    const tableHints = tableId ? getTableColumnContextHints(tableId, activeModuleId) : [];
    const appHints = [
      ...scopedVariableHints(scopedVariables),
      ...tableHints,
      ...contextHints,
      ...hints.appHints,
      ...serverHints,
    ];
    if (singleLine) appHints.push(...paramHints);
    const allHints = { ...hints, appHints };

    if (!singleLine || hasWorkflowSuggestions) {
      return getSuggestionsForMultiLine(context, allHints, hints, lang, paramHints) as CompletionResult;
    }

    const word = context.matchBefore(/\w*/);
    if (!word) return null;

    const originalInput = context.state.doc.toString();
    const totalReferences = (originalInput.match(/{{/g) || []).length;
    let input = originalInput;

    if (totalReferences > 0) {
      const cursor = context.state.selection.main.head;
      let currentWord = originalInput.substring(cursor, context.pos);
      if (currentWord.length === 0) {
        const start = originalInput.lastIndexOf('{{', context.pos);
        currentWord = removeNestedDoubleCurlyBraces(originalInput.substring(start, context.pos));
      }
      currentWord = currentWord.split(' ').pop() ?? '';
      input = '{{' + currentWord.replace(/\n/g, '') + '}}';
    }

    return {
      from: word.from,
      options: getAutocompletion(input, fieldMeta?.validation?.schema?.type, allHints, totalReferences, originalInput),
      validFor: /^\{\{.*\}\}$/,
      filter: false,
    };
  });

  return useMemo(() => {
    const language = singleLine
      ? languages[lang === 'jsx' ? 'jsx' : 'javascript']
      : languages[lang as keyof typeof languages];
    const extensions: Extension[] = [getTooltipExtension(ownerDocument), features];
    if (language) extensions.push(language);
    if (!showSuggestions) return extensions;
    if (supported) {
      extensions.push(
        autocompletion({ override: [source], ...suggestionOptions(getContext) }),
        suggestionChrome(getContext)
      );
      return extensions;
    }

    const complete = completeLegacy;

    if (singleLine) {
      extensions.push(
        autocompletion({
          override: [complete],
          compareCompletions: compareCompletionsToday,
          aboveCursor: false,
          defaultKeymap: true,
          positionInfo: () => ({
            class: 'cm-completionInfo-top cm-custom-completion-info cm-custom-singleline-completion-info',
          }),
          maxRenderedOptions: 10,
        })
      );
    } else {
      extensions.push(
        javascriptLanguage.data.of({ autocomplete: complete }),
        languages.python.language.data.of({ autocomplete: complete }),
        languages.sql.language.data.of({ autocomplete: complete }),
        languages.css.language.data.of({ autocomplete: sassCompletionSource }),
        autocompletion({
          override: [complete],
          activateOnTyping: true,
          compareCompletions: compareCompletionsToday,
        })
      );
    }

    extensions.push(completionLabelTooltip);
    return extensions;
  }, [completeLegacy, features, getContext, lang, ownerDocument, showSuggestions, singleLine, source, supported]);
}
