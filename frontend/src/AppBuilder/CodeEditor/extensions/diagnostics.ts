import { forceLinting, forEachDiagnostic, linter, type Action, type Diagnostic } from '@codemirror/lint';
import { Annotation, StateEffect, Transaction, type Extension } from '@codemirror/state';
import { isolateHistory } from '@codemirror/commands';
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import useStore from '@/AppBuilder/_stores/store';
import { createDiagnosticTracker, type DiagnosticCause } from './analytics';
import { regionsFor } from './bindings';
import type { FieldContext } from './fieldContext';
import { runRules } from './runRules';
import { warningInspectorPathFor } from './runtimeValues';
import { ignoreWarning, setBindingWarnings } from './warningActions';
import { shouldShowDiagnostic, warningPreferences } from './warningPreferences';
import type { CodeHinterDiagnostic, Range } from './types';

const refresh = StateEffect.define<null>();
const appliedFix = Annotation.define<'quick_fix' | 'popup_fix'>();

const checkedText = new WeakMap<Diagnostic, string>();
// The last run's Warnings that got no underline, for the hover card. Kept with the text they were found in.
const hiddenWarnings = new WeakMap<EditorView, { text: string; items: CodeHinterDiagnostic[] }>();

export function hiddenWarningAt(view: EditorView, from: number, to: number): CodeHinterDiagnostic | undefined {
  const last = hiddenWarnings.get(view);
  if (!last || last.text !== view.state.doc.toString()) return;
  return last.items.find((item) => item.from < to && from < item.to);
}

export function fixHiddenWarning(view: EditorView, diagnostic: CodeHinterDiagnostic) {
  if (!diagnostic.fix) return;
  const expected = view.state.sliceDoc(diagnostic.from, diagnostic.to);
  applyFix(view, diagnostic.from, diagnostic.to, diagnostic.fix.insert, 'popup_fix', expected);
}
const warningContexts = new WeakMap<CodeHinterDiagnostic, FieldContext>();

export function ignoreFromPreview(diagnostic: CodeHinterDiagnostic) {
  const context = warningContexts.get(diagnostic);
  if (context) ignoreWarning(context, diagnostic);
}

export function turnOffWarningsFromPreview(diagnostic: CodeHinterDiagnostic) {
  const context = warningContexts.get(diagnostic);
  if (context) setBindingWarnings(context, false);
}

export function changeToAction(label: string, insert: string, expected?: string): Action {
  return { name: label, apply: (view, from, to) => applyFix(view, from, to, insert, 'quick_fix', expected) };
}

function applyFix(
  view: EditorView,
  from: number,
  to: number,
  insert: string,
  cause: 'quick_fix' | 'popup_fix',
  expected?: string
) {
  if (
    view.state.readOnly ||
    !view.state.facet(EditorView.editable) ||
    (expected !== undefined && view.state.sliceDoc(from, to) !== expected)
  )
    return;
  const delimiter = from > 0 ? view.state.sliceDoc(from - 1, from) : '';
  if (delimiter === '"' || delimiter === "'") {
    insert = JSON.stringify(insert).slice(1, -1);
    if (delimiter === "'") insert = insert.replace(/'/g, "\\'");
  } else if (delimiter === '.' && !/^[A-Za-z_$][\w$]*$/.test(insert)) {
    if (view.state.sliceDoc(Math.max(0, from - 2), from) !== '?.') from--;
    insert = '[' + JSON.stringify(insert) + ']';
  }
  view.dispatch({
    changes: { from, to, insert },
    annotations: [appliedFix.of(cause), Transaction.userEvent.of('input.complete'), isolateHistory.of('full')],
  });
  view.focus();
  forceLinting(view);
}

export function fixFromPreview(view: EditorView, diagnostic: CodeHinterDiagnostic) {
  if (!diagnostic.fix) return;
  const insert = diagnostic.fix.insert;
  let match: (Range & { expected: string }) | undefined;
  forEachDiagnostic(view.state, (item, from, to) => {
    const expected = checkedText.get(item);
    if (
      expected !== undefined &&
      item.from === diagnostic.from &&
      item.to === diagnostic.to &&
      item.message === diagnostic.message
    )
      match = { from, to, expected };
  });
  if (match) applyFix(view, match.from, match.to, insert, 'popup_fix', match.expected);
}

type Page = { name: string; id: string; components?: Record<string, { component: { name: string } }> };

function pageNamesChanged(before: Page[] = [], after: Page[] = []): boolean {
  if (before === after) return false;
  if (before.length !== after.length) return true;
  return before.some((page, index) => {
    const next = after[index];
    if (page.id !== next.id || page.name !== next.name) return true;
    if (page.components === next.components) return false;
    const entries = Object.entries(page.components ?? {});
    return (
      entries.length !== Object.keys(next.components ?? {}).length ||
      entries.some(([id, item]) => next.components?.[id]?.component.name !== item.component.name)
    );
  });
}

const trackingKey = (item: CodeHinterDiagnostic) => JSON.stringify([item.ruleId, item.path]);

export function codeHinterLinter(
  getContext: () => FieldContext,
  onDiagnostics?: (diagnostics: CodeHinterDiagnostic[]) => void,
  enabled: () => boolean = () => true
): Extension {
  const states = ViewPlugin.fromClass(
    class {
      started = false;
      cause: DiagnosticCause = 'other';
      tracker?: ReturnType<typeof createDiagnosticTracker>;
      trackerId?: string;
      unsubscribe?: () => void;
      unsubscribePreferences?: () => void;
      destroyed = false;
      queued = false;
      mappedRegions = new Map<string, Range[]>();

      constructor(readonly view: EditorView) {}

      update(update: ViewUpdate) {
        if (update.focusChanged && this.view.hasFocus && enabled()) this.start();
        for (const transaction of update.transactions) {
          if (transaction.effects.some((effect) => effect.is(refresh))) this.cause = 'other';
          if (transaction.docChanged) {
            for (const [key, regions] of this.mappedRegions) {
              this.mappedRegions.set(
                key,
                regions
                  .map(({ from, to }) => ({
                    from: transaction.changes.mapPos(from, -1),
                    to: transaction.changes.mapPos(to, 1),
                  }))
                  .filter(({ from, to }) => from < to)
              );
            }
            this.cause =
              transaction.annotation(appliedFix) ??
              (transaction.isUserEvent('input') || transaction.isUserEvent('delete') ? 'edit' : 'other');
          }
        }
      }

      start() {
        if (this.started) return;
        this.started = true;
        const { moduleId } = getContext();
        this.unsubscribePreferences = warningPreferences.subscribe(() => this.queueRefresh());
        this.unsubscribe = useStore.subscribe(
          (next: ReturnType<typeof useStore.getState>, previous: ReturnType<typeof useStore.getState>) => {
            const before = previous.modules[moduleId];
            const after = next.modules[moduleId];
            if (
              before?.componentNameIdMapping === after?.componentNameIdMapping &&
              before?.queryNameIdMapping === after?.queryNameIdMapping &&
              !pageNamesChanged(before?.pages, after?.pages)
            )
              return;
            this.queueRefresh();
          }
        );
      }

      queueRefresh() {
        if (this.queued) return;
        this.queued = true;
        queueMicrotask(() => {
          this.queued = false;
          if (!this.destroyed) {
            this.view.dispatch({ effects: refresh.of(null) });
            forceLinting(this.view);
          }
        });
      }

      destroy() {
        this.destroyed = true;
        this.unsubscribe?.();
        this.unsubscribePreferences?.();
      }
    }
  );

  return [
    states,
    linter(
      (view): Diagnostic[] => {
        const state = view.plugin(states);
        if (!state || !enabled()) {
          onDiagnostics?.([]);
          return [];
        }
        if (view.hasFocus) state.start();
        if (!state.started) return [];

        const text = view.state.doc.toString();
        const context = getContext();
        const preferences = warningPreferences.getSnapshot();
        const diagnostics = runRules(text, context).filter((item) =>
          shouldShowDiagnostic(preferences, context.appId, item)
        );
        const head = view.state.selection.main.head;
        const visible = diagnostics.filter((item) => !view.hasFocus || head < item.from || head > item.to);
        const firstWarning = visible.find((item) => item.level === 'warning');
        const underlined = visible.filter((item) => item.level === 'error' || item === firstWarning);
        for (const item of visible) {
          if (item.level === 'warning') warningContexts.set(item, context);
        }
        hiddenWarnings.set(view, { text, items: visible.filter((item) => !underlined.includes(item)) });
        onDiagnostics?.(visible);
        const identity = JSON.stringify([
          context.appId,
          context.entityId,
          context.fieldKey,
          context.surface,
          context.buildMode,
        ]);
        if (state.trackerId !== identity) {
          state.trackerId = identity;
          state.tracker = createDiagnosticTracker(context);
        }
        const regions = regionsFor(text, context.mode);
        const bounds = regions.map(({ from, to }) =>
          context.mode === 'code' ? { from, to } : { from: from - 2, to: to + 2 }
        );
        state.tracker?.afterRun(
          diagnostics,
          state.cause,
          regions.some(({ from, to }) => from < to),
          underlined,
          (item) =>
            (state.mappedRegions.get(trackingKey(item)) ?? []).some((old) =>
              bounds.some((current) => current.from < old.to && old.from < current.to)
            )
        );
        state.mappedRegions.clear();
        for (const item of diagnostics) {
          const region = bounds.find(({ from, to }) => from <= item.from && item.to <= to);
          if (!region) continue;
          const key = trackingKey(item);
          const values = state.mappedRegions.get(key) ?? [];
          values.push(region);
          state.mappedRegions.set(key, values);
        }
        state.cause = 'other';
        return underlined.map((item) => {
          const expected = text.slice(item.from, item.to);
          const actions: Action[] = [];
          if (item.fix && !view.state.readOnly && view.state.facet(EditorView.editable)) {
            actions.push(changeToAction(item.fix.label, item.fix.insert, expected));
          }
          if (item.level === 'warning') {
            const inspectorPath = warningInspectorPathFor(item, context, view.dom.ownerDocument);
            if (inspectorPath) {
              actions.push({
                name: 'Open in Inspector',
                apply: () => useStore.getState().queryPanel.openRuntimeInspector(inspectorPath),
              });
            }
            if (context.appId) actions.push({ name: 'Ignore', apply: () => ignoreWarning(context, item) });
            actions.push({ name: 'Turn off all warnings', apply: () => setBindingWarnings(context, false) });
          }
          const diagnostic: Diagnostic = {
            from: item.from,
            to: item.to,
            severity: item.level,
            message: item.message,
            renderMessage: () => {
              const owner = view.dom.ownerDocument;
              const content = owner.createElement('div');
              content.textContent = item.message;
              if (item.help) {
                const help = owner.createElement('div');
                help.textContent = item.help;
                content.append(help);
              }
              return content;
            },
            actions,
          };
          checkedText.set(diagnostic, expected);
          return diagnostic;
        });
      },
      {
        delay: 750,
        needsRefresh: (update) =>
          update.focusChanged ||
          update.selectionSet ||
          update.transactions.some((transaction) => transaction.effects.some((effect) => effect.is(refresh))),
      }
    ),
  ];
}
