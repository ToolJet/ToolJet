import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Activity, AppWindow, Braces, Fingerprint, Gauge, Globe, KeyRound, Layers, Mail, Plug, Search, Sparkles, Users } from 'lucide-react';
import './env-vars.css';

/*
 * The Environment Variables page. The variables stay in the page's own Markdown tables, so
 * adding one is still a table row; these components only arrange and search them:
 *  - EnvExplorer: category cards, a search bar, and the groups below them.
 *  - EnvGroup: one category. While a search runs it shows only the rows that match.
 *  - Anchors: keeps old links to headings that are now table rows.
 */

const ICONS = { key: KeyRound, layers: Layers, users: Users, sso: Fingerprint, mail: Mail, ai: Sparkles, apps: AppWindow, limits: Gauge, react: Braces, plug: Plug, network: Globe, activity: Activity };
const NAME = /^[A-Z][A-Z0-9_]+$/;
const Query = createContext({ query: '', report: () => {} });

/* Mark each variable row: data-var to search by, an id to link to, and a # link to it. */
function tagRows(root) {
  root.querySelectorAll('tbody tr').forEach((tr) => {
    if (tr.dataset.var) return;
    const cell = tr.querySelector('td');
    const name = cell?.querySelector('code')?.textContent.trim();
    if (!name || !NAME.test(name)) return;
    tr.dataset.var = name;
    if (!document.getElementById(name)) tr.id = name;
    cell.classList.add('ev-name');
    const link = document.createElement('a');
    link.href = `#${name}`;
    link.className = 'ev-link';
    link.title = `Link to ${name}`;
    link.setAttribute('aria-label', `Link to ${name}`);
    link.textContent = '#';
    cell.appendChild(link);
  });
}

/* Show a table only if one of its rows matches, and a sub-heading only if a table under it does. */
function showMatches(root) {
  let heading = null;
  let found = false;
  const close = () => heading && heading.toggleAttribute('data-ev-off', !found);
  [...root.children].forEach((node) => {
    if (node.tagName === 'H3') { close(); heading = node; found = false; }
    if (node.tagName === 'TABLE') {
      const hit = !!node.querySelector('tr[data-var]:not([data-ev-off])');
      node.toggleAttribute('data-ev-off', !hit);
      found = found || hit;
    }
  });
  close();
}

/** One category of variables, with its heading inside. */
export function EnvGroup({ id, children }) {
  const { query, report } = useContext(Query);
  const box = useRef(null);
  const [empty, setEmpty] = useState(false);

  useEffect(() => { tagRows(box.current); }, []);
  useEffect(() => {
    const root = box.current;
    const rows = [...root.querySelectorAll('tr[data-var]')];
    let shown = rows.length;
    if (query) {
      shown = 0;
      rows.forEach((tr) => {
        const hit = tr.textContent.toLowerCase().includes(query);
        tr.toggleAttribute('data-ev-off', !hit);
        if (hit) shown += 1;
      });
      showMatches(root);
    } else {
      root.querySelectorAll('[data-ev-off]').forEach((node) => node.removeAttribute('data-ev-off'));
    }
    setEmpty(Boolean(query) && shown === 0);
    report(id, rows.length, shown);
  }, [query, id, report]);

  return (
    <section ref={box} className="ev-group" data-searching={query ? '' : undefined} hidden={empty || undefined}>
      {children}
    </section>
  );
}

/** Invisible targets for links to headings that no longer exist. */
export function Anchors({ ids }) {
  return ids.split(' ').map((id) => <span key={id} id={id} className="ev-anchor" aria-hidden="true" />);
}

/* Scroll to the variable in the address bar and flash its row. Rows get their ids after the
   page renders, so the browser can't do this by itself. */
function goToVariable() {
  const name = decodeURIComponent(window.location.hash.slice(1));
  const row = name && document.getElementById(name);
  if (!row || !row.matches('tr[data-var]')) return;
  row.scrollIntoView({ block: 'center' });
  row.classList.remove('ev-flash');
  void row.offsetWidth;
  row.classList.add('ev-flash');
}

/** Category cards and a search bar above the groups, which are its children. */
export function EnvExplorer({ children }) {
  const groups = React.Children.toArray(children).filter((el) => el.type === EnvGroup).map((el) => el.props);
  const [text, setText] = useState('');
  const [counts, setCounts] = useState({});
  const query = text.trim().toLowerCase();
  const top = useRef(null);

  const report = useCallback((id, total, shown) => {
    setCounts((c) => (c[id] && c[id].total === total && c[id].shown === shown ? c : { ...c, [id]: { total, shown } }));
  }, []);

  // The groups tag their rows first (child effects run before this one), so ids exist here.
  useEffect(() => {
    goToVariable();
    window.addEventListener('hashchange', goToVariable);
    return () => window.removeEventListener('hashchange', goToVariable);
  }, []);

  // Typing in the pinned bar far down the page collapses everything above, so bring the
  // results back to just under the bar.
  useEffect(() => {
    if (!query || !top.current) return;
    const nav = document.querySelector('.navbar')?.offsetHeight || 60;
    const y = top.current.getBoundingClientRect().top;
    if (y < nav) window.scrollTo({ top: y + window.scrollY - nav, behavior: 'instant' });
  }, [query]);

  const values = Object.values(counts);
  const total = values.reduce((n, c) => n + c.total, 0);
  const shown = values.reduce((n, c) => n + c.shown, 0);

  // Selecting a variable's name copies it.
  const copy = (e) => {
    const code = e.target.closest('td.ev-name > code');
    if (!code || !navigator.clipboard) return;
    navigator.clipboard.writeText(code.textContent.trim()).then(() => {
      code.dataset.copied = '';
      setTimeout(() => delete code.dataset.copied, 1400);
    }).catch(() => {});
  };

  return (
    <div className="ev" onClick={copy}>
      <nav className="ev-cards" aria-label="Categories of variables">
        {groups.map((g) => {
          const Icon = ICONS[g.icon] || KeyRound;
          const c = counts[g.id];
          return (
            <a key={g.id} href={`#${g.id}`} className="ev-card" data-dim={(query && c && c.shown === 0) || undefined} onClick={() => setText('')}>
              <span className="ev-card__head">
                <i><Icon size={16} aria-hidden="true" /></i>
                <b>{g.label}</b>
                <em>{c ? (query ? `${c.shown}/${c.total}` : c.total) : ''}</em>
              </span>
              <span className="ev-card__text">{g.summary}</span>
            </a>
          );
        })}
      </nav>

      <div ref={top} aria-hidden="true" />
      <div className="ev-bar">
        <label className="ev-search">
          <Search size={16} aria-hidden="true" />
          <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search by name or by what it does, such as SMTP or session" aria-label="Search environment variables" />
        </label>
        <span className="ev-count" aria-live="polite">{total ? (query ? `${shown} of ${total} variables` : `${total} variables`) : ''}</span>
        {text && <button type="button" className="ev-clear" onClick={() => setText('')}>Clear</button>}
      </div>

      <Query.Provider value={{ query, report }}>{children}</Query.Provider>

      {query && total > 0 && shown === 0 && (
        <p className="ev-empty">No variable matches “{text.trim()}”. Try part of its name, or a word from what it does.</p>
      )}
    </div>
  );
}
