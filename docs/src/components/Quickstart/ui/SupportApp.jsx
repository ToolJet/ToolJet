import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, CircleCheck, CircleDashed, Inbox, Plus, Search, TrendingUp, X } from 'lucide-react';
import Art from './art';
import { APP, ME, STATUSES, TICKETS, VOLUME } from '../data';

const VIEWS = [
  ['All tickets', Inbox, () => true],
  ['Unassigned', CircleDashed, (t) => !t.owner],
  ['Resolved', CircleCheck, (t) => t.status === 'Resolved'],
];
const PEAK = Math.max(...VOLUME.flatMap(([, opened, resolved]) => [opened, resolved]));
const total = (days, i) => days.reduce((sum, d) => sum + d[i], 0);
const RESOLVED = total(VOLUME.slice(-7), 2);
const GROWTH = Math.round((RESOLVED / total(VOLUME.slice(0, 7), 2) - 1) * 100);

const initials = (name) => name.split(' ').map((w) => w[0]).slice(0, 2).join('');
const tint = (name) => [...name].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 5;
export const Face = ({ name, round }) => <i className="app__face" data-tint={tint(name)} data-round={round || undefined}>{initials(name)}</i>;
const Status = ({ name }) => <span className="app__status"><i style={{ background: STATUSES[name] }} />{name}</span>;

export const Priority = ({ level }) => <span className="app__priority" data-level={level}><u /><u /><u />{level}</span>;

export const matches = (search) => {
  const text = search.trim().toLowerCase();
  return (t) => !text || `${t.customer} ${t.issue}`.toLowerCase().includes(text);
};
export const newTicket = (tickets, { customer, issue }) => (
  { id: tickets.length + 1, customer, issue, contact: customer, message: issue, created: 'Just now', status: 'Open', priority: 'Medium', owner: null }
);

export function NewTicket({ add, close }) {
  const [customer, setCustomer] = useState('');
  const [issue, setIssue] = useState('');
  const submit = (e) => {
    e.preventDefault();
    if (customer.trim() && issue.trim()) add({ customer: customer.trim(), issue: issue.trim() });
  };
  return (
    <div className="app__overlay">
      <form className="app__form" onSubmit={submit} aria-label="New ticket">
        <b>New ticket</b>
        <button type="button" className="u-x" aria-label="Close" onClick={close}><X size={16} /></button>
        <label>Customer<input required autoFocus value={customer} placeholder="Harbor Foods" onChange={(e) => setCustomer(e.target.value)} /></label>
        <label>Issue<input required value={issue} placeholder="What do they need?" onChange={(e) => setIssue(e.target.value)} /></label>
        <button type="submit" className="app__new">Create ticket</button>
      </form>
    </div>
  );
}

function Volume() {
  return (
    <div className="app__card app__chart">
      <div className="app__legend"><b>Ticket volume</b><span><i data-series="1" /> Opened</span><span><i data-series="2" /> Resolved</span></div>
      <div className="app__bars" role="img" aria-label={`Tickets opened and resolved per day. ${VOLUME.map(([day, a, b]) => `${day}: ${a} opened, ${b} resolved`).join('. ')}`}>
        {VOLUME.map(([day, opened, resolved], i) => (
          <div key={day} style={{ '--i': i }}>
            <i data-series="1" style={{ height: `${(opened / PEAK) * 100}%` }} />
            <i data-series="2" style={{ height: `${(resolved / PEAK) * 100}%` }} />
            <span className="app__tip" data-end={i > 9 || undefined}><b>{day}</b>{opened} opened<br />{resolved} resolved</span>
          </div>
        ))}
      </div>
      <div className="app__days"><span>{VOLUME[0][0]}</span><span>{VOLUME[7][0]}</span><span>{VOLUME[13][0]}</span></div>
    </div>
  );
}

export function Ticket({ ticket, change, close }) {
  const [reply, setReply] = useState('');
  const resolved = ticket.status === 'Resolved';
  const send = (e) => {
    e.preventDefault();
    if (!reply.trim()) return;
    change({ replies: [...(ticket.replies || []), reply.trim()], status: 'Waiting', owner: ticket.owner || ME });
    setReply('');
  };
  return (
    <aside className="app__ticket" aria-label={ticket.issue}>
      <div className="app__tickethead"><Status name={ticket.status} /><button type="button" className="u-x" aria-label="Close ticket" onClick={close}><X size={16} /></button></div>
      <p className="app__title">{ticket.issue}</p>
      <dl>
        <dt>Customer</dt><dd><Face name={ticket.customer} />{ticket.customer}</dd>
        <dt>Owner</dt><dd>{ticket.owner ? <><Face name={ticket.owner} round />{ticket.owner}</> : <button type="button" className="app__link" onClick={() => change({ owner: ME })}>Assign to me</button>}</dd>
      </dl>
      <div className="app__thread">
        <small>{ticket.contact} · {ticket.created}</small>
        <p>{ticket.message}</p>
        {(ticket.replies || []).map((r, i) => <p key={`${i}-${r}`} data-mine>{r}</p>)}
      </div>
      <form className="app__reply" onSubmit={send}>
        <input value={reply} placeholder={`Reply to ${ticket.contact.split(' ')[0]}`} aria-label="Reply" onChange={(e) => setReply(e.target.value)} />
        <button type="submit" aria-label="Send reply"><ArrowUp size={15} /></button>
      </form>
      <button type="button" className="app__resolve" onClick={() => change({ status: resolved ? 'Open' : 'Resolved' })}>
        {!resolved && <CircleCheck size={15} />} {resolved ? 'Reopen ticket' : 'Resolve ticket'}
      </button>
    </aside>
  );
}

/**
 * The support desk as built in React Builder: a real, working little app that adapts to its container.
 * open: id of the ticket to show. priority: show the priority column.
 */
export default function SupportApp({ open: startOpen = null, priority = false }) {
  const [tickets, setTickets] = useState(TICKETS);
  const [view, setView] = useState(0);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState(startOpen);
  const [adding, setAdding] = useState(false);
  const list = useRef(null);
  useEffect(() => setOpen(startOpen), [startOpen]);

  const shown = tickets
    .filter(VIEWS[view][2])
    .filter((t) => !status || t.status === status)
    .filter(matches(search));
  const current = tickets.find((t) => t.id === open);

  const go = (i) => {
    setView(i);
    setStatus('');
    setOpen(null);
  };
  const add = (ticket) => {
    setTickets([newTicket(tickets, ticket), ...tickets]);
    setSearch('');
    go(0);
    setAdding(false);
    if (list.current) list.current.scrollTop = 0;
  };

  return (
    <div className="app-box"><div className="app" data-priority={priority || undefined}>
      <nav className="app__side" aria-label="Tickets">
        <div className="app__brand"><Art name="logo" size={26} /><b>{APP}</b></div>
        {VIEWS.map(([name, Icon, match], i) => (
          <button type="button" key={name} aria-pressed={i === view} onClick={() => go(i)}>
            <Icon size={17} /><span>{name}</span><em>{tickets.filter(match).length}</em>
          </button>
        ))}
        <div className="app__me"><Face name={ME} round /><span>{ME}</span></div>
      </nav>

      <div className="app__main">
        <div className="app__head">
          <b>{VIEWS[view][0]}</b>
          <label className="app__search">
            <Search size={15} />
            <input value={search} placeholder="Search tickets" aria-label="Search tickets" onChange={(e) => setSearch(e.target.value)} />
          </label>
          <button type="button" className="app__new" onClick={() => setAdding(true)}><Plus size={16} />New ticket</button>
        </div>

        <div className="app__figures">
          <div className="app__card"><span>Open now</span><strong>{tickets.filter((t) => t.status !== 'Resolved').length}</strong><small>{tickets.filter((t) => !t.owner).length} unassigned</small></div>
          <div className="app__card"><span>First reply</span><strong>14 min</strong><small>6 min faster</small></div>
          <div className="app__card"><span>Resolved</span><strong>{RESOLVED}</strong><small data-up><TrendingUp size={13} /> {GROWTH}% this week</small></div>
          <Volume />
        </div>

        <div className="app__card app__list">
          <div className="app__chips" role="group" aria-label="Status">
            {['', ...Object.keys(STATUSES)].map((s) => (
              <button type="button" key={s} aria-pressed={s === status} onClick={() => setStatus(s)}>
                {s && <i style={{ background: STATUSES[s] }} />}{s || 'All'}
              </button>
            ))}
          </div>
          <div className="app__rows" ref={list}>
            {shown.map((t) => (
              <button type="button" className="app__row" key={t.id} data-qs={`ticket-${t.id}`} aria-pressed={t.id === open} onClick={() => setOpen(t.id)}>
                <Face name={t.customer} />
                <span className="app__issue"><b>{t.issue}</b><small>{t.customer}</small></span>
                <Status name={t.status} />
                {priority && <Priority level={t.priority} />}
                <span className="app__owner">{t.owner ? <><Face name={t.owner} round />{t.owner}</> : <small>Unassigned</small>}</span>
                <small className="app__when">{t.created}</small>
              </button>
            ))}
            {!shown.length && <div className="app__none">No tickets match.</div>}
          </div>
        </div>
      </div>

      {current && <Ticket key={current.id} ticket={current} close={() => setOpen(null)} change={(c) => setTickets(tickets.map((t) => (t.id === open ? { ...t, ...c } : t)))} />}
      {adding && <NewTicket add={add} close={() => setAdding(false)} />}
    </div></div>
  );
}
