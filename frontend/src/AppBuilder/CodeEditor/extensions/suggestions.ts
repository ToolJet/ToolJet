import {
  CompletionContext,
  completionStatus,
  insertCompletionText,
  pickedCompletion,
  selectedCompletion,
  type Completion,
  type CompletionSource,
} from '@codemirror/autocomplete';
import { StateEffect, StateField, type Extension } from '@codemirror/state';
import { keymap, showTooltip, ViewPlugin, type EditorView, type ViewUpdate } from '@codemirror/view';
import useStore from '@/AppBuilder/_stores/store';
import { findBindings, parseRegion } from './bindings';
import type { FieldContext } from './fieldContext';
import { NAMESPACES, pathFor, referencesIn } from './references';
import { entriesAt, getRuntimeValues, isSecretPath, readReference } from './runtimeValues';
import { signatureForReference, signatureLabel } from './signatures';
import type { Reference } from './types';
import { describeValue, KIND_WORDS, previewEntries, valueAt, type ValueDescription } from './values';

export const DESCRIPTIONS: Record<string, string> = {
  components: 'Components on this page',
  queries: 'Queries in this app',
  variables: 'App variables',
  page: 'The current page',
  globals: 'Workspace and current user information',
  constants: 'Workspace constants',
  actions: 'Actions you can call in JavaScript',
  input: 'Values passed to this module',
  parameters: 'Parameters passed to this query',
  secrets: 'Workspace secrets resolved on the server',
  'queries.*.data': 'Result from the query',
  'queries.*.rawData': 'Result before transformation',
  'queries.*.isLoading': 'Whether the query is running',
  'queries.*.request': 'Last request sent by the query',
  'queries.*.response': 'Last response returned by the query',
  'queries.*.responseHeaders': 'Headers returned by the query',
  'queries.*.error': 'Error from the last run',
  'queries.*.metadata': 'Additional information from the last run',
  'globals.currentUser': 'The signed-in user',
  'globals.server': 'Global values resolved on the server',
  'page.handle': 'The current page handle',
  'page.name': 'The current page name',
  'page.variables': 'Variables on the current page',
};

type Suggestion = Completion & {
  codeHinter: true;
  detailText: string;
  valueKind: ValueDescription['kind'];
  steppable: boolean;
  deprecated: boolean;
  description?: string;
  heading: string;
  note?: string;
  // The type mark that leads the row: a value kind, `action`, `component`, `query` or `ns-<namespace>`.
  mark: string;
  // The right end names a kind (a count, `Table`) and not a live value.
  detailIsKind?: boolean;
};

export function isCodeHinterSuggestion(completion: Completion | null): completion is Suggestion {
  return completion != null && 'codeHinter' in completion;
}

type Box = { top: number; bottom: number; left: number; right: number };

const insertKey = /^[A-Za-z_$][\w$]*$/;
const sentinel = '__tooljetCompletionHere__';

function atCursor(context: CompletionContext, field: FieldContext) {
  const { state, pos } = context;
  const text = state.doc.toString();
  const binding = field.mode === 'binding';
  const region = binding
    ? findBindings(text).find(({ from, to }) => from <= pos && pos <= to)
    : { from: 0, to: text.length };
  const unmatched = binding && !region ? text.lastIndexOf('{{', pos - 2) : -1;
  if (!region && (unmatched < 0 || text.indexOf('}}', unmatched + 2) >= 0 || unmatched + 2 > pos)) return null;
  const from = region?.from ?? unmatched + 2;
  const to = region?.to ?? text.length;
  const prefix = text.slice(from, pos);
  const word = /[\w$]*$/.exec(prefix)?.[0] ?? '';
  const start = pos - word.length;
  const { tree } = parseRegion(text, { from, to }, field.mode);
  const node = tree.resolveInner(pos - from, -1);
  for (let current: typeof node | null = node; current; current = current.parent) {
    if (current.name === 'Interpolation') break;
    if (['String', 'TemplateString', 'LineComment', 'BlockComment', 'RegExp'].includes(current.name)) return null;
  }
  const before = text.slice(from, start);
  if (!/\.$/.test(before)) {
    return {
      word,
      from: start,
      path: null,
      localNames: field.mode === 'code' ? localNamesAt(tree, text, from, pos) : [],
    };
  }
  const source = before + sentinel;
  const parsed = parseRegion(source, { from: 0, to: source.length }, field.mode);
  const ref = referencesIn(parsed.tree, source, 0).find(
    (candidate) => candidate.segments[candidate.segments.length - 1]?.name === sentinel
  );
  if (!ref || ref.computed) return null;
  return { word, from: start, path: { ...ref, segments: ref.segments.slice(0, -1) }, localNames: [] };
}

function localNamesAt(
  tree: ReturnType<typeof parseRegion>['tree'],
  text: string,
  offset: number,
  position: number
): string[] {
  const names: string[] = [];
  tree.iterate({
    enter(node) {
      if (node.name !== 'VariableDefinition' || node.from + offset > position) return;
      let current = node.node.parent;
      while (current && !['Block', 'Script', 'ParamList', 'ForStatement'].includes(current.name))
        current = current.parent;
      const scope = current?.name === 'ParamList' ? current.parent : current;
      if ((!scope || scope.to + offset >= position) && node.to > node.from) {
        names.push(text.slice(offset + node.from, offset + node.to));
      }
    },
  });
  return Array.from(new Set(names));
}

function joinReference(ref: Reference, name: string): Reference {
  return { ...ref, segments: [...ref.segments, { name, from: 0, to: 0 }] };
}

export function entityLabel(ref: Reference, field: FieldContext): string | undefined {
  if (ref.segments.length !== 1) return;
  const store = useStore.getState();
  const name = String(ref.segments[0].name);
  if (ref.namespace === 'components') {
    const id = field.componentIdByName(name);
    if (!id) return;
    const component = store.getComponentDefinition(id, field.moduleId)?.component;
    return component?.displayName || component?.component;
  }
  if (ref.namespace === 'queries') {
    const id = field.queryIdByName(name);
    if (!id) return;
    const queries = store.dataQuery.queries.modules[field.moduleId] ?? [];
    const query = queries.find((candidate: { id: string }) => candidate.id === id);
    return (
      query?.plugin?.name ||
      (
        { restapi: 'REST API', runjs: 'Run JavaScript', runpy: 'Run Python', tooljetdb: 'ToolJet Database' } as Record<
          string,
          string
        >
      )[query?.kind] ||
      query?.kind
    );
  }
}

export function markElement(document: Document, kind: string, small = false): HTMLElement {
  const mark = document.createElement('span');
  mark.className = 'codehinter-mark codehinter-mark-' + kind + (small ? ' codehinter-mark-small' : '');
  mark.setAttribute('aria-hidden', 'true');
  return mark;
}

function infoPane(
  document: Document,
  label: string,
  value: unknown,
  mark: string,
  description?: string,
  entityOf?: (key: string) => string | undefined
): HTMLElement {
  const panel = document.createElement('div');
  panel.className = 'codehinter-info-pane';
  const summary = describeValue(value);
  const head = document.createElement('div');
  head.className = 'codehinter-card-head';
  const title = document.createElement('strong');
  title.textContent = label;
  const kind = document.createElement('small');
  kind.textContent = mark.startsWith('ns-') ? String(summary.count ?? 0) : (KIND_WORDS[summary.kind] ?? '');
  head.append(markElement(document, mark), title, kind);
  panel.append(head);
  if (description) {
    const line = document.createElement('p');
    line.className = 'codehinter-card-desc';
    line.textContent = description;
    panel.append(line);
  }
  const rows = document.createElement('div');
  rows.className = 'codehinter-card-rows';
  if (typeof value === 'string') {
    rows.textContent = value;
  } else {
    const { entries, remaining } = previewEntries(value, 7);
    for (const [key, item] of entries) {
      const row = document.createElement('div');
      row.className = 'codehinter-detail-row';
      const name = document.createElement('span');
      name.textContent = key;
      const detail = document.createElement('span');
      const entity = entityOf?.(key);
      const { kind, short } = describeValue(item, {
        secret: label === 'secrets' || label === 'server',
      });
      detail.className = entity ? 'codehinter-suggestion-kind' : 'codehinter-value-' + kind;
      detail.textContent = entity ?? short;
      const rowMark = entity ? (mark === 'ns-queries' ? 'query' : 'component') : kind;
      row.append(markElement(document, rowMark, true), name, detail);
      rows.append(row);
    }
    if (remaining) {
      const more = document.createElement('div');
      more.className = 'codehinter-card-more';
      more.textContent = 'and ' + remaining + ' more';
      rows.append(more);
    }
  }
  panel.append(rows);
  return panel;
}

function row(
  field: FieldContext,
  document: Document | undefined,
  reference: Reference,
  label: string,
  suffix: string,
  value: unknown,
  heading: string,
  namespace?: boolean,
  boost = 0
): Suggestion | null {
  const signature = signatureForReference(reference, field);
  const action = Boolean(signature) || typeof value === 'function';
  if (field.mode === 'binding' && action) return null;
  if (reference.namespace === 'actions' && label === 'abortQuery') return null;
  const summary = describeValue(value, { secret: isSecretPath(reference) });
  const entity = entityLabel(reference, field);
  const steppable = !action && summary.kind !== 'secret' && (Boolean(namespace || entity) || summary.steppable);
  const description =
    signature?.says ??
    DESCRIPTIONS[pathFor(reference)] ??
    (reference.namespace === 'queries' && reference.segments.length === 2
      ? DESCRIPTIONS['queries.*.' + reference.segments[1].name]
      : undefined);
  let insert = suffix;
  if (steppable) insert += '.';
  if (action) insert += '(';
  const queryName = reference.namespace === 'queries' && reference.segments[0]?.name;
  const queryId = typeof queryName === 'string' ? field.queryIdByName(queryName) : undefined;
  const note =
    queryId && !useStore.getState().hasQueryRun(queryId, field.moduleId)
      ? reference.segments.length === 1
        ? "Hasn't run yet"
        : 'Empty until the query runs'
      : summary.kind === 'empty' && !namespace && !entity
        ? 'Empty right now'
        : undefined;
  const detail = namespace
    ? String(summary.count ?? 0)
    : (entity ?? (signature ? signatureLabel(signature) : summary.short));
  const showInfo = summary.steppable || (summary.kind === 'text' && typeof value === 'string' && value.length > 26);
  const mark = namespace
    ? 'ns-' + label
    : entity
      ? reference.namespace === 'queries'
        ? 'query'
        : 'component'
      : action
        ? 'action'
        : summary.kind;
  return {
    label,
    codeHinter: true,
    mark,
    detailIsKind: Boolean(namespace || entity),
    detailText: detail,
    steppable,
    valueKind: action ? 'action' : summary.kind,
    description,
    heading,
    note,
    deprecated: Boolean(signature?.deprecated),
    boost: boost - (signature?.deprecated ? 1000 : action ? 1 : 0),
    type: action ? 'function' : namespace ? 'namespace' : 'variable',
    ...(document && showInfo && !action
      ? {
          info: () =>
            infoPane(document, label, value, mark, description, (key) =>
              namespace ? entityLabel(joinReference(reference, key), field) : undefined
            ),
        }
      : {}),
    apply(view, completion, from, to) {
      const start =
        suffix.startsWith('[') &&
        view.state.sliceDoc(from - 1, from) === '.' &&
        view.state.sliceDoc(from - 2, from) !== '?.'
          ? from - 1
          : from;
      view.dispatch({
        ...insertCompletionText(view.state, insert, start, to),
        annotations: pickedCompletion.of(completion),
      });
    },
  };
}

const rootReference = (namespace: string): Reference => ({ from: 0, to: 0, namespace, segments: [], computed: false });
const standardTypes: Record<string, object> = {
  list: Array.prototype,
  text: String.prototype,
  number: Number.prototype,
  boolean: Boolean.prototype,
};

export function codeHinterCompletionSource(getContext: () => FieldContext, ownerDocument?: Document): CompletionSource {
  return (context) => {
    const field = getContext();
    const target = atCursor(context, field);
    if (!target) return null;
    const values = getRuntimeValues(field);
    const owner = context.view?.dom.ownerDocument ?? ownerDocument;
    const heading = target.path ? pathFor(target.path) : target.word ? 'Everything in this app' : 'Where to start';
    const options: Suggestion[] = [];
    const add = (option: Suggestion | null) => {
      if (option) options.push(option);
    };
    if (target.path) {
      const { path } = target;
      if (!field.roots.has(path.namespace) || isSecretPath(path)) return null;
      for (const [key, value] of entriesAt(path, values, field)) {
        const insert = insertKey.test(key) ? key : '[' + (/^\d+$/.test(key) ? key : JSON.stringify(key)) + ']';
        add(row(field, owner, joinReference(path, key), key, insert, value, heading));
      }
      const description = describeValue(readReference(path, values, true));
      const prototype = standardTypes[description.kind];
      if (prototype) {
        for (const key of Object.getOwnPropertyNames(prototype)) {
          if (key === 'constructor' || options.some((option) => option.label === key)) continue;
          if (typeof valueAt(prototype, key) !== 'function') continue;
          options.push({
            label: key,
            type: 'function',
            apply: key + '(',
            codeHinter: true,
            mark: 'action',
            valueKind: 'action',
            detailText: '',
            steppable: false,
            deprecated: false,
            heading,
            boost: -2,
          });
        }
      }
    } else {
      const namespaces = [
        ...field.rowNames,
        'parameters',
        ...NAMESPACES,
        'input',
        'secrets',
        ...(field.mode === 'code' ? ['actions'] : []),
      ].filter((name) => field.roots.has(name));
      namespaces.forEach((name, index) => {
        const base = rootReference(name);
        const value = valueAt(values, name);
        const boost = (namespaces.length - index) / 100;
        add(row(field, owner, base, name, name, value, heading, true, boost));
        if (!target.word) return;
        for (const [key, item] of entriesAt(base, values, field)) {
          const full = joinReference(base, key);
          add(row(field, owner, full, key, pathFor(full), item, heading, false, boost));
        }
      });
      if (target.word) {
        for (const label of target.localNames) {
          options.push({
            label,
            codeHinter: true,
            mark: 'other',
            detailText: '',
            valueKind: 'other',
            steppable: false,
            deprecated: false,
            heading,
            type: 'variable',
            boost: 0.15,
          });
        }
      }
    }
    return { from: target.from, options };
  };
}

export function suggestionOptions(getContext: () => FieldContext) {
  return {
    tooltipClass: () => 'codehinter-suggestions',
    optionClass: (option: Completion) =>
      isCodeHinterSuggestion(option) && option.deprecated ? 'codehinter-deprecated' : '',
    icons: false,
    maxRenderedOptions: 60,
    activateOnCompletion: (option: Completion) => isCodeHinterSuggestion(option) && option.steppable,
    compareCompletions: (left: Completion, right: Completion) => left.label.localeCompare(right.label),
    addToOptions: [
      {
        position: 20,
        render: (option: Completion, _state: unknown, view: EditorView) =>
          isCodeHinterSuggestion(option) ? markElement(view.dom.ownerDocument, option.mark) : null,
      },
      {
        position: 80,
        render: (option: Completion, _state: unknown, view: EditorView) => {
          if (!isCodeHinterSuggestion(option)) return null;
          const detail = view.dom.ownerDocument.createElement('span');
          detail.className =
            'codehinter-suggestion-detail ' +
            (option.detailIsKind ? 'codehinter-suggestion-kind' : 'codehinter-value-' + option.valueKind);
          detail.textContent = option.detailText;
          return detail;
        },
      },
      {
        position: 90,
        render: (option: Completion, _state: unknown, view: EditorView) => {
          if (!isCodeHinterSuggestion(option) || !option.steppable) return null;
          const chevron = view.dom.ownerDocument.createElement('span');
          chevron.className = 'codehinter-suggestion-chevron';
          chevron.setAttribute('aria-hidden', 'true');
          return chevron;
        },
      },
    ],
    // The pane opens level with the top of the list, right of it when the window has room there (a query
    // field), else left (a right-sidebar field). A custom positionInfo must return the offset too; the editor
    // parks the pane off-screen until it gets one.
    positionInfo: (_view: EditorView, list: Box, _option: Box, info: Box, space: Box) => ({
      style: 'top: ' + Math.min(0, space.bottom - (info.bottom - info.top) - list.top) + 'px',
      class:
        space.right - list.right >= info.right - info.left + 16 ? 'cm-completionInfo-right' : 'cm-completionInfo-left',
    }),
  };
}

const noMatch = StateEffect.define<string | null>();
const noMatches = StateField.define<string | null>({
  create: () => null,
  update(value, transaction) {
    for (const effect of transaction.effects) if (effect.is(noMatch)) return effect.value;
    return transaction.docChanged || transaction.selection || completionStatus(transaction.state) === 'active'
      ? null
      : value;
  },
  provide: (field) =>
    showTooltip.compute([field], (state) => {
      const label = state.field(field);
      if (!label) return null;
      return {
        pos: state.selection.main.head,
        create(view) {
          const dom = view.dom.ownerDocument.createElement('div');
          dom.className = 'codehinter-suggestion-footer';
          dom.textContent = 'Nothing here matches ' + label;
          return { dom };
        },
      };
    }),
});

export function suggestionChrome(getContext: () => FieldContext): Extension {
  return [
    noMatches,
    keymap.of([
      {
        key: 'Escape',
        run(view) {
          if (!view.state.field(noMatches)) return false;
          view.dispatch({ effects: noMatch.of(null) });
          return true;
        },
      },
    ]),
    ViewPlugin.fromClass(
      class {
        destroyed = false;

        update({ view, state, startState, focusChanged }: ViewUpdate) {
          const status = completionStatus(state);
          const previous = completionStatus(startState);
          if (focusChanged && !view.hasFocus && state.field(noMatches)) {
            queueMicrotask(() => {
              if (!this.destroyed && !view.hasFocus) view.dispatch({ effects: noMatch.of(null) });
            });
            return;
          }
          if (status === 'active') {
            queueMicrotask(() => {
              if (this.destroyed || completionStatus(view.state) !== 'active') return;
              const completion = selectedCompletion(view.state);
              if (!isCodeHinterSuggestion(completion)) return;
              const owner = view.dom.ownerDocument;
              const id = view.contentDOM.getAttribute('aria-activedescendant');
              const active = id ? owner.getElementById(id) : null;
              const list = active?.closest('.cm-tooltip-autocomplete');
              if (!list) return;
              const header = list.querySelector('.codehinter-suggestion-header') ?? owner.createElement('div');
              const footer = list.querySelector('.codehinter-suggestion-footer') ?? owner.createElement('div');
              header.className = 'codehinter-suggestion-header';
              footer.className = 'codehinter-suggestion-footer';
              // The path so far reads as breadcrumbs, with the level being browsed in full strength.
              const path = /\s/.test(completion.heading) ? null : completion.heading.split('.');
              header.replaceChildren();
              header.classList.toggle('codehinter-suggestion-crumbs', Boolean(path));
              if (!path) header.textContent = completion.heading;
              path?.forEach((part, index) => {
                if (index > 0) header.append('/');
                const crumb = owner.createElement(index === path.length - 1 ? 'strong' : 'span');
                crumb.textContent = part;
                header.append(crumb);
              });
              const says = [completion.description, completion.note].filter(Boolean).join('. ');
              footer.replaceChildren();
              footer.classList.toggle('codehinter-suggestion-says', Boolean(says));
              if (says) footer.textContent = says;
              else
                for (const [keys, does] of [
                  [['↑', '↓'], 'move'],
                  [['↵'], 'pick'],
                  [['esc'], 'close'],
                ] as const) {
                  for (const key of keys) {
                    const cap = owner.createElement('kbd');
                    cap.textContent = key;
                    footer.append(cap);
                  }
                  footer.append(does);
                }
              if (!header.parentElement) list.prepend(header);
              if (!footer.parentElement) list.append(footer);
            });
          } else if (previous === 'pending' && !status && view.hasFocus) {
            const context = new CompletionContext(state, state.selection.main.head, true, view);
            const label = atCursor(context, getContext())?.word;
            if (label)
              queueMicrotask(() => {
                if (!this.destroyed && view.hasFocus && view.state === state)
                  view.dispatch({ effects: noMatch.of(label) });
              });
          }
        }

        destroy() {
          this.destroyed = true;
        }
      }
    ),
  ];
}
