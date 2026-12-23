import React from 'react';
import Link from '@docusaurus/Link';
import { ArrowRight } from 'lucide-react';
import { useVersionedHref } from '@site/src/components/DocBlocks';
import PlanBadge from '@site/src/components/PlanBadge';

function Item({ to, title, children, plan }) {
  return (
    <Link to={useVersionedHref(to)} className="po-link">
      <b>{title}{plan && <PlanBadge type={plan} />}</b>
      <span>{children}</span>
      <ArrowRight size={14} aria-hidden="true" />
    </Link>
  );
}

/** Where to read more about a stage: a short grid of linked pages. */
export default function Links({ items }) {
  return (
    <div className="po-links">
      {items.map(([to, title, text, plan]) => <Item key={to} to={to} title={title} plan={plan}>{text}</Item>)}
    </div>
  );
}
