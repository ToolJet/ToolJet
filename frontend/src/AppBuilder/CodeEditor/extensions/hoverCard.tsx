import React from 'react';
import { createRoot } from 'react-dom/client';
import { completionStatus } from '@codemirror/autocomplete';
import { forEachDiagnostic } from '@codemirror/lint';
import {
  closeHoverTooltips,
  hasHoverTooltips,
  hoverTooltip,
  keymap,
  type EditorView,
  type Tooltip,
} from '@codemirror/view';
import { Mark, PreviewButtons } from '../PreviewButtons';
import { fixHiddenWarning, hiddenWarningAt, ignoreFromPreview } from './diagnostics';
import type { FieldContext } from './fieldContext';
import { notesFor } from './notes';
import { pathFor, walkReferences } from './references';
import { getRuntimeValues, inspectorPathFor, isSecretPath, readReference } from './runtimeValues';
import { signatureForReference, signatureLabel } from './signatures';
import { DESCRIPTIONS, entityLabel } from './suggestions';
import type { Reference } from './types';
import { ValueTree } from './ValueTree';
import { describeValue, KIND_WORDS } from './values';

function referenceAt(text: string, position: number, context: FieldContext) {
  for (const reference of walkReferences(text, context.mode)) {
    if (!context.roots.has(reference.namespace) || reference.computed) continue;
    if (reference.from <= position && position < reference.to) {
      return { reference, index: -1, from: reference.from, to: reference.to };
    }
    for (let index = 0; index < reference.segments.length; index++) {
      const segment = reference.segments[index];
      let { from, to } = segment;
      if (text[from - 1] === '[') from--;
      if (text[to] === ']') to++;
      if (['"', "'"].includes(text[from - 1]) && text[from - 2] === '[') from -= 2;
      if (['"', "'"].includes(text[to]) && text[to + 1] === ']') to += 2;
      if (from <= position && position < to) return { reference, index, from, to };
    }
  }
}

export function hoverAt(view: EditorView, position: number, context: FieldContext): Tooltip | null {
  if (completionStatus(view.state) === 'active') return null;
  const target = referenceAt(view.state.doc.toString(), position, context);
  if (!target) return null;
  let hasDiagnostic = false;
  forEachDiagnostic(view.state, (_item, from, to) => {
    if (from < target.to && target.from < to) hasDiagnostic = true;
  });
  // CodeMirror's lint hover already displays the diagnostic and its quick fix.
  if (hasDiagnostic) return null;
  const owner = view.dom.ownerDocument;
  // A Warning without an underline still gets one card: its message, its fix and Ignore, and no value under it.
  const warning = hiddenWarningAt(view, target.from, target.to);
  if (warning) {
    return {
      pos: target.from,
      end: target.to,
      above: false,
      arrow: true,
      create() {
        const dom = owner.createElement('div');
        dom.className = 'codehinter-hover-card';
        const root = createRoot(dom);
        const close = () => view.dispatch({ effects: closeHoverTooltips });
        const editable = !view.state.readOnly;
        root.render(
          <div>
            <div className="codehinter-card-band codehinter-card-band-warning">
              <Mark kind="warning" />
              <div className="codehinter-card-message">
                <strong>{warning.message}</strong>
                {warning.help && <div>{warning.help}</div>}
              </div>
            </div>
            <PreviewButtons
              primary={
                warning.fix && editable
                  ? { label: warning.fix.label, run: () => fixHiddenWarning(view, warning) }
                  : undefined
              }
              secondary={
                context.appId && (
                  <button
                    type="button"
                    onClick={() => {
                      ignoreFromPreview(warning);
                      close();
                    }}
                  >
                    Ignore
                  </button>
                )
              }
            />
          </div>
        );
        return { dom, destroy: () => queueMicrotask(() => root.unmount()) };
      },
    };
  }
  const reference = { ...target.reference, segments: target.reference.segments.slice(0, target.index + 1) };
  const label = String(reference.segments[target.index]?.name ?? reference.namespace);
  return {
    pos: target.from,
    end: target.to,
    above: false,
    arrow: true,
    create() {
      const values = getRuntimeValues(context);
      const value = readReference(reference, values);
      const description = describeValue(value, { secret: isSecretPath(reference) });
      const signature = signatureForReference(reference, context);
      const action = Boolean(signature) || description.kind === 'action';
      const notes = notesFor(reference, target.index, context, values);
      const summary = signature ? signatureLabel(signature) : description.short;
      const details = signature?.says ?? DESCRIPTIONS[pathFor(reference)];
      const tree = !action && description.kind !== 'secret';
      const dom = owner.createElement('div');
      dom.className = 'codehinter-hover-card';
      const root = createRoot(dom);
      const close = () => view.dispatch({ effects: closeHoverTooltips });
      // The card widens a step for every level that is open, up to the cap in styles.scss.
      const widen = (depth: number) => {
        dom.style.setProperty('--codehinter-tree-depth', String(depth));
        view.requestMeasure();
      };
      const primary = notes.find((note) => note.button)?.button;
      const kind = action ? 'action' : description.kind;
      const entity = entityLabel(reference, context);
      const mark =
        target.index < 0
          ? 'ns-' + reference.namespace
          : entity
            ? reference.namespace === 'queries'
              ? 'query'
              : 'component'
            : kind;
      root.render(
        <div
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              view.focus();
              close();
            }
          }}
        >
          <div className="codehinter-card-head">
            <Mark kind={mark} />
            <strong>{label}</strong>
            <small>{entity ?? (description.steppable ? description.short : KIND_WORDS[kind])}</small>
          </div>
          {details && <p className="codehinter-card-desc">{details}</p>}
          {notes.map((note) => (
            <div key={note.id} className="codehinter-note">
              <span>
                {note.text}
                {note.help && <div>{note.help}</div>}
              </span>
              {note.button && note.button === primary && (
                <PreviewButtons
                  primary={{
                    ...primary,
                    async run() {
                      const execution = primary.run();
                      if (execution) {
                        await execution;
                        if (dom.isConnected) close();
                      }
                    },
                  }}
                />
              )}
            </div>
          ))}
          {!entity && !description.steppable && target.index >= 0 && (
            <div className="codehinter-answer">
              <span className={'codehinter-value codehinter-value-' + kind}>{summary}</span>
            </div>
          )}
          {tree && (
            <ValueTree
              value={value}
              lead={entity && reference.namespace === 'queries' ? 'data' : undefined}
              isSecret={(path) =>
                isSecretPath({
                  ...reference,
                  segments: [...reference.segments, ...path.map((name) => ({ name }))],
                } as Reference)
              }
              onDepth={widen}
            />
          )}
          <PreviewButtons inspectorPath={action ? undefined : inspectorPathFor(reference, context, owner)} />
        </div>
      );
      return { dom, destroy: () => queueMicrotask(() => root.unmount()) };
    },
  };
}

export function codeHinterHoverCard(getContext: () => FieldContext) {
  return [
    hoverTooltip((view, position) => hoverAt(view, position, getContext()), {
      hoverTime: 300,
      hideOn: (transaction) => transaction.docChanged || completionStatus(transaction.state) === 'active',
    }),
    keymap.of([
      {
        key: 'Escape',
        run(view) {
          if (!hasHoverTooltips(view.state)) return false;
          view.dispatch({ effects: closeHoverTooltips });
          return true;
        },
      },
    ]),
  ];
}
