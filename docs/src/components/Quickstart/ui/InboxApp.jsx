import React, { useState } from 'react';
import { ArrowLeft, CircleCheck, Paperclip, Search } from 'lucide-react';
import Art from './art';
import { Face, NewTicket, Priority, matches, newTicket } from './SupportApp';
import { APP, ME, STATUSES, TICKETS } from '../data';

const OWNERS = [
  ['All', () => true],
  ['Mine', (t) => t.owner === ME],
  ['Unassigned', (t) => !t.owner],
];
const Tag = ({ name }) => <span className="inbox__tag" style={{ '--status': STATUSES[name] }}><i />{name}</span>;

function Conversation({ ticket, change, back }) {
  const [reply, setReply] = useState('');
  const resolved = ticket.status === 'Resolved';
  const send = (e) => {
    e.preventDefault();
    if (!reply.trim()) return;
    change({ replies: [...(ticket.replies || []), reply.trim()], status: 'Waiting', owner: ticket.owner || ME });
    setReply('');
  };
  return (
    <>
      <div className="inbox__open" data-part="3">
        <div className="inbox__subject">
          <button type="button" className="inbox__back" aria-label="Back to the queue" onClick={back}><ArrowLeft size={17} /></button>
          <b>{ticket.issue}</b>
          <button type="button" className="inbox__quiet" onClick={() => change({ status: resolved ? 'Open' : 'Resolved' })}>
            <CircleCheck size={15} /> {resolved ? 'Reopen' : 'Resolve'}
          </button>
        </div>
        <div className="inbox__meta"><Tag name={ticket.status} /><Priority level={ticket.priority} /><span>{ticket.owner || <button type="button" className="app__link" onClick={() => change({ owner: ME })}>Assign to me</button>}</span></div>
        <div className="inbox__thread">
          <div className="inbox__message">
            <Face name={ticket.contact} round />
            <div>
              <p><b>{ticket.contact}</b><small>{ticket.created}</small></p>
              <p>{ticket.message}</p>
              {ticket.file && <span className="inbox__file"><Paperclip size={13} /> {ticket.file}</span>}
            </div>
          </div>
          {(ticket.replies || []).map((r, i) => (
            <div className="inbox__message" key={`${i}-${r}`} data-mine>
              <Face name={ticket.owner || ME} round />
              <div><p><b>{ticket.owner || ME}</b><small>Support</small></p><p>{r}</p></div>
            </div>
          ))}
        </div>
        <form className="inbox__reply" onSubmit={send}>
          <input value={reply} placeholder={`Reply to ${ticket.contact}`} aria-label="Reply" onChange={(e) => setReply(e.target.value)} />
          <button type="submit" className="app__new">Send</button>
        </form>
      </div>
      <aside className="inbox__about" data-part="3">
        <Face name={ticket.customer} />
        <b>{ticket.customer}</b>
        <small>{ticket.contact}</small>
        <dl>
          <dt>Status</dt><dd>{ticket.status}</dd>
          <dt>Priority</dt><dd>{ticket.priority}</dd>
          <dt>Owner</dt><dd>{ticket.owner || 'Unassigned'}</dd>
          <dt>Received</dt><dd>{ticket.created}</dd>
        </dl>
      </aside>
    </>
  );
}

/**
 * The support desk as built in the Visual Builder: the queue beside the
 * selected conversation. It works, and adapts to its container.
 * picked: the selected component. button: label of the New ticket button; null
 * leaves its place empty. built (0-3): how much exists while ToolJet AI builds it.
 */
export default function InboxApp({ picked, button = 'New ticket', built = 3 }) {
  const [tickets, setTickets] = useState(TICKETS);
  const [owner, setOwner] = useState(0);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(TICKETS[0].id);
  const [reading, setReading] = useState(false); // phones show the queue or the conversation
  const [adding, setAdding] = useState(false);

  const shown = tickets.filter(OWNERS[owner][1]).filter(matches(search));
  const current = tickets.find((t) => t.id === open);
  const add = (t) => {
    const ticket = newTicket(tickets, t);
    setTickets([ticket, ...tickets]);
    setOwner(0);
    setSearch('');
    setOpen(ticket.id);
    setAdding(false);
  };

  return (
    <div className="app-box"><div className="app inbox" data-built={built} data-picked={picked} data-reading={reading || undefined}>
      <div className="inbox__head" data-part="1">
        <Art name="logo" size={24} /><b>{APP}</b>
        <label className="app__search">
          <Search size={15} />
          <input value={search} placeholder="Search tickets" aria-label="Search tickets" onChange={(e) => setSearch(e.target.value)} />
        </label>
        {button === null ? <span className="app__drop" data-qs="drop" /> : <button type="button" className="app__new" onClick={() => setAdding(true)}>{button}</button>}
      </div>
      <div className="inbox__body">
        <div className="inbox__queue" data-part="2">
          <div className="inbox__tabs" role="group" aria-label="Owner">
            {OWNERS.map(([name, match], i) => <button type="button" key={name} aria-pressed={i === owner} onClick={() => setOwner(i)}>{name} <em>{tickets.filter(match).length}</em></button>)}
          </div>
          <div className="inbox__list">
            {shown.map((t) => (
              <button type="button" key={t.id} aria-pressed={t.id === open} onClick={() => { setOpen(t.id); setReading(true); }}>
                <Face name={t.customer} round />
                <span><b>{t.customer}</b><small>{t.created}</small></span>
                <span>{t.issue}</span>
                <Tag name={t.status} />
              </button>
            ))}
            {!shown.length && <div className="app__none">No tickets match.</div>}
          </div>
        </div>
        <Conversation key={current.id} ticket={current} back={() => setReading(false)} change={(c) => setTickets(tickets.map((t) => (t.id === open ? { ...t, ...c } : t)))} />
      </div>
      {adding && <NewTicket close={() => setAdding(false)} add={add} />}
    </div></div>
  );
}
