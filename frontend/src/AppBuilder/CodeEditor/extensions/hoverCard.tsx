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
import { PreviewButtons } from '../PreviewButtons';
import type { FieldContext } from './fieldContext';
import { notesFor } from './notes';
import { pathFor, walkReferences } from './references';
import { getRuntimeValues, inspectorPathFor, isSecretPath, readReference } from './runtimeValues';
import { signatureForReference, signatureLabel } from './signatures';
import { DESCRIPTIONS } from './suggestions';
import { describeValue, previewEntries } from './values';
import type { Reference } from './types';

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
  const reference = { ...target.reference, segments: target.reference.segments.slice(0, target.index + 1) };
  const label = String(reference.segments[target.index]?.name ?? reference.namespace);
  const owner = view.dom.ownerDocument;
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
      const { entries, remaining } =
        action || description.kind === 'secret' ? { entries: [], remaining: 0 } : previewEntries(value, 6);
      const dom = owner.createElement('div');
      dom.className = 'codehinter-hover-card';
      const root = createRoot(dom);
      const close = () => view.dispatch({ effects: closeHoverTooltips });
      const primary = notes.find((note) => note.button)?.button;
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
          <strong>{label}</strong>
          {details && <div>{details}</div>}
          <div className={'codehinter-detail-row codehinter-value-' + (action ? 'action' : description.kind)}>
            <span>{summary}</span>
            <span>{action ? 'action' : description.kind}</span>
          </div>
          {entries.map(([name, value]) => (
            <div key={name} className="codehinter-detail-row">
              <span>{name}</span>
              <span>{describeValue(value).short}</span>
            </div>
          ))}
          {remaining > 0 && <div>and {remaining} more</div>}
          {notes.map((note) => (
            <div key={note.id}>
              {note.text}
              {note.help && <div>{note.help}</div>}
            </div>
          ))}
          <PreviewButtons
            primary={
              primary && {
                ...primary,
                async run() {
                  const execution = primary.run();
                  if (execution) {
                    await execution;
                    if (dom.isConnected) close();
                  }
                },
              }
            }
            inspectorPath={action ? undefined : inspectorPathFor(reference, context, owner)}
          />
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
