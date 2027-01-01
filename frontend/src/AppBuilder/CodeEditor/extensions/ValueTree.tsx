import React, { useEffect, useState } from 'react';
import { Mark } from '../PreviewButtons';
import { describeValue, valueAt } from './values';

const FIRST = 6;
// ponytail: a level shows at most this many rows once opened in full; past it the Inspector is the place to read.
const ALL = 100;

type Props = {
  value: unknown;
  // The key shown first at the top level: a query's card leads with what it returned.
  lead?: string;
  isSecret?: (path: string[]) => boolean;
  // How many levels are open, so the card can widen to keep values readable.
  onDepth?: (depth: number) => void;
};

function keysOf(value: unknown): string[] {
  if (Array.isArray(value)) return Array.from({ length: value.length }, (_, index) => String(index));
  return value && typeof value === 'object' ? Object.keys(value) : [];
}

// A value's fields as a tree inside one card: a row that holds an object or a list opens in place on click.
// What is open lives in this component, so every newly opened card starts closed.
export function ValueTree({ value, lead, isSecret, onDepth }: Props) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) =>
    setOpen((current) => {
      const next = new Set(current);
      // Closing a row closes what was open under it; the tab separates path parts, so "a" never matches "ab".
      if (!next.delete(id)) next.add(id);
      else next.forEach((other) => other.startsWith(id + '\t') && next.delete(other));
      return next;
    });
  const depth = Math.max(0, ...Array.from(open, (id) => (id.endsWith('…') ? 0 : id.split('\t').length)));
  useEffect(() => onDepth?.(depth), [depth, onDepth]);

  const rows = (parent: unknown, path: string[]): React.ReactNode[] => {
    let keys = keysOf(parent);
    if (!path.length && lead && keys.includes(lead)) keys = [lead, ...keys.filter((key) => key !== lead)];
    const moreId = [...path, '…'].join('\t');
    const shown = keys.slice(0, open.has(moreId) ? ALL : FIRST);
    const out = shown.flatMap((key) => {
      const item = valueAt(parent, key);
      const here = [...path, key];
      const id = here.join('\t');
      const secret = isSecret?.(here) ?? false;
      const described = describeValue(item, { secret });
      const expanded = described.steppable ? open.has(id) : undefined;
      return [
        <div
          key={id}
          role="treeitem"
          tabIndex={-1}
          aria-level={here.length}
          aria-expanded={expanded}
          data-row={id}
          className={
            'codehinter-detail-row codehinter-tree-row' + (described.steppable ? ' codehinter-tree-branch' : '')
          }
          style={{ paddingInlineStart: 0.25 + path.length * 0.625 + 'rem' }}
          onClick={described.steppable ? () => toggle(id) : undefined}
        >
          <Mark kind={described.kind} small />
          <span>{key}</span>
          <span
            className={'codehinter-value-' + described.kind}
            title={typeof item === 'string' && !secret && item !== described.short ? item.slice(0, 500) : undefined}
          >
            {described.short}
          </span>
          {described.steppable && <span className="codehinter-tree-chevron" aria-hidden="true" />}
        </div>,
        ...(expanded ? rows(item, here) : []),
      ];
    });
    const remaining = keys.length - shown.length;
    if (remaining > 0) {
      out.push(
        open.has(moreId) ? (
          <div key={moreId} className="codehinter-card-more" style={{ marginInlineStart: path.length * 0.625 + 'rem' }}>
            and {remaining} more
          </div>
        ) : (
          <button
            key={moreId}
            type="button"
            className="codehinter-card-more"
            style={{ marginInlineStart: path.length * 0.625 + 'rem' }}
            onClick={() => toggle(moreId)}
          >
            and {remaining} more
          </button>
        )
      );
    }
    return out;
  };

  const items = rows(value, []);
  if (!items.length) return null;
  return (
    <div
      role="tree"
      className="codehinter-card-rows codehinter-tree"
      // One row is in the tab order; the arrow keys move between rows and open or close them.
      onFocus={(event) =>
        event.target === event.currentTarget &&
        event.currentTarget.querySelector<HTMLElement>('[role=treeitem]')?.focus()
      }
      tabIndex={0}
      // A click opens a row without taking the cursor out of the editor; the keyboard reaches the tree with Tab.
      onMouseDown={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        const all = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role=treeitem]'));
        const at = all.indexOf(event.target as HTMLElement);
        if (at < 0) return;
        const row = all[at];
        const expanded = row.getAttribute('aria-expanded');
        const move = { ArrowDown: 1, ArrowUp: -1 }[event.key];
        if (move) all[at + move]?.focus();
        else if (
          (event.key === 'ArrowRight' && expanded === 'false') ||
          (event.key === 'ArrowLeft' && expanded === 'true') ||
          ((event.key === 'Enter' || event.key === ' ') && expanded)
        )
          toggle(row.dataset.row as string);
        else return;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {items}
    </div>
  );
}
