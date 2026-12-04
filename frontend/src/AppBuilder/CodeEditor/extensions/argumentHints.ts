import { syntaxTree } from '@codemirror/language';
import { StateEffect, StateField, type EditorState } from '@codemirror/state';
import { EditorView, showTooltip, type Tooltip } from '@codemirror/view';
import type { FieldContext } from './fieldContext';
import { referencesIn } from './references';
import { signatureForReference } from './signatures';

export function argumentTooltip(state: EditorState, context: FieldContext): Tooltip | null {
  if (context.mode !== 'code') return null;
  const pos = state.selection.main.head;
  const tree = syntaxTree(state);
  let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, -1);
  while (node && node.name !== 'ArgList') node = node.parent;
  if (!node || pos <= node.from || (node.lastChild?.name === ')' && pos >= node.to)) return null;
  const callee = node.parent?.name === 'CallExpression' ? node.parent.firstChild : null;
  if (!callee) return null;
  const ref = referencesIn(tree, state.doc.toString(), 0).find(
    (reference) => reference.from === callee.from && reference.call
  );
  const signature = ref && signatureForReference(ref, context);
  if (!signature) return null;
  let active = 0;
  for (let part = node.firstChild; part && part.to <= pos; part = part.nextSibling) {
    if (part.name === ',') active++;
  }
  return {
    pos,
    above: true,
    strictSide: true,
    arrow: true,
    create(view) {
      const document = view.dom.ownerDocument;
      const dom = document.createElement('div');
      dom.className = 'codehinter-argument-hint';
      const title = document.createElement('div');
      title.append(signature.name + '(');
      signature.args.forEach(({ name }, index) => {
        if (index > 0) title.append(', ');
        const argument = document.createElement(index === active ? 'strong' : 'span');
        argument.textContent = name;
        title.append(argument);
      });
      title.append(')');
      dom.append(title);
      const description = document.createElement('div');
      description.textContent = signature.says;
      dom.append(description);
      if (signature.deprecated) dom.append('Deprecated');
      const choices = signature.args[active]?.oneOf;
      if (choices) {
        const help = document.createElement('div');
        help.textContent = choices.join(', ');
        dom.append(help);
      }
      return { dom };
    },
  };
}

export function argumentHints(getContext: () => FieldContext) {
  const focus = StateEffect.define<boolean>();
  return [
    EditorView.focusChangeEffect.of((_state, focused) => focus.of(focused)),
    StateField.define<readonly Tooltip[]>({
      create: () => [],
      update(previous, transaction) {
        const focusChange = transaction.effects.find((item) => item.is(focus));
        if (focusChange && !focusChange.value) return [];
        if (!transaction.docChanged && !transaction.selection && !focusChange) return previous;
        const tooltip = argumentTooltip(transaction.state, getContext());
        return tooltip ? [tooltip] : [];
      },
      provide: (field) => showTooltip.computeN([field], (state) => state.field(field)),
    }),
  ];
}
