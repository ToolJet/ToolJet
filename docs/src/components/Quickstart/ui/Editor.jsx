import React from 'react';
import {
  Bug, Check, Code, Copy, DatabaseZap, EllipsisVertical, ExternalLink, GitCompareArrows, History,
  LockKeyhole, Maximize2, Moon, PanelBottomOpen, PanelLeftOpen, Plus, ScanSearch, Search, Settings, Share2, ShieldCheck, WrapText, X,
} from 'lucide-react';
import Art from './art';
import { Dialog } from './kit';
import SupportApp from './SupportApp';
import { APP, APP_SLUG, HOST } from '../data';

const ENVS = ['Development', 'Staging', 'Production'];
const DOT = ['#bf4f03', '#f5a623', '#1e823b'];

/** The bar on top of both editors. Only React Builder apps have security checks. */
export function Header({ env, badge, checks, children }) {
  return (
    <div className="u-ehead">
      <Art name="logo" size={27} />
      <b>{APP}</b>
      <span className="u-badge">{badge}</span>
      <div className="u-ehead__mid">{children}<span className="u-preview">Preview <ExternalLink size={15} /></span></div>
      <div className="u-ehead__end">
        <GitCompareArrows size={16} color="#acb2b9" />
        <span className="u-version" data-qs="version"><i style={{ background: DOT[env] }} /> v1 <s /> {ENVS[env]}</span>
        {checks && <span className="u-issues"><ShieldCheck size={15} color="#1e823b" /> No issues</span>}
        <s />
        <span className="u-share" data-qs="share"><Share2 size={15} /> Share</span>
      </div>
    </div>
  );
}

export const Foot = () => (
  <div className="u-efoot">
    <span data-on><ScanSearch size={14} /> Inspector</span>
    <span><Bug size={14} /> Debugger</span>
    <PanelBottomOpen size={14} />
  </div>
);

const Rail = () => (
  <div className="u-rail">
    <span><Art name="ai" size={17} /></span>
    <span><DatabaseZap size={16} /></span>
    <s />
    <span><ScanSearch size={16} /></span>
    <span><LockKeyhole size={16} /></span>
    <span><History size={16} /></span>
    <span><Settings size={16} /></span>
    <div className="u-rail__foot"><i>MC</i><Moon size={16} /></div>
  </div>
);

/* ----- code panel ----- */
export const CODE = [
  "import React from 'react';",
  "import { useAppQuery } from '../tooljet.gen';",
  "import { PageHeader } from '../components/PageHeader';",
  "import { TicketTable } from '../components/TicketTable';",
  "import { VolumeChart } from '../components/VolumeChart';",
  '',
  '/* The tickets screen: every open request, newest first. */',
  'COLUMNS',
  '',
  'export const Tickets: React.FC = () => {',
  "  const tickets = useAppQuery('listTickets');",
  '  const rows = tickets.data ?? [];',
  '',
  '  return (',
  '    <div className="space-y-5">',
  '      <PageHeader title="All tickets" />',
  '      <VolumeChart rows={rows} />',
  '      <TicketTable',
  '        rows={rows}',
  '        columns={COLUMNS}',
  '        loading={tickets.isLoading}',
  '      />',
  '    </div>',
  '  );',
  '};',
];
export const columnsLine = (edited) => `const COLUMNS = ['customer', 'issue', 'status'${edited ? ", 'priority'" : ''}];`;

const TOKEN = /(\/\*.*?\*\/)|('[^']*'|"[^"]*")|\b(import|from|const|export|return)\b|(<\/?)([A-Za-z]+)|\b(React|FC|COLUMNS|useAppQuery|PageHeader|TicketTable|VolumeChart|Tickets|className|title|rows|columns|loading|tickets)\b|([{}()[\]])/g;
export function highlight(line) {
  const out = [];
  let last = 0;
  for (const m of line.matchAll(TOKEN)) {
    if (m.index > last) out.push(line.slice(last, m.index));
    const kind = ['c', 's', 'k', 'p', 't', 'v', 'p'][m.slice(1).findIndex(Boolean)];
    if (m[4]) out.push(<i key={m.index} className="k-p">{m[4]}</i>, <i key={`${m.index}t`} className="k-t">{m[5]}</i>);
    else out.push(<i key={m.index} className={`k-${m[2] === "'priority'" ? 's k-new' : kind}`}>{m[0]}</i>);
    last = m.index + m[0].length;
  }
  out.push(line.slice(last));
  return out;
}

function CodePanel({ edited, saved }) {
  const dirty = Boolean(edited) !== Boolean(saved);
  return (
    <div className="u-codepanel" data-qs="code">
      <div className="u-codepanel__head">
        <PanelLeftOpen size={16} color="#acb2b9" /><Search size={16} color="#acb2b9" />
        <b>Code</b>
        <div className="u-mini"><span data-on>Files</span><span>Open locally</span></div>
        <span>24 files</span>
        <X size={16} color="#acb2b9" />
      </div>
      <div className="u-codepanel__tabs">
        <span>Tickets.tsx {dirty ? <u /> : <X size={12} />}</span>
        <WrapText size={16} />
        <strong data-qs="save" data-dirty={dirty || undefined}>{dirty ? 'Save' : 'Saved'}</strong>
      </div>
      <div className="u-codepanel__path">src/App/Tickets.tsx</div>
      <div className="u-lines">
        {CODE.map((line, i) => {
          const editable = line === 'COLUMNS';
          return (
            <div key={`${i}-${line}`} data-qs={editable ? 'line' : undefined} data-edited={(editable && edited) || undefined}>
              <span>{i + 1}</span><code>{highlight(editable ? columnsLine(edited) : line)}</code>
            </div>
          );
        })}
      </div>
      <div className="u-codepanel__foot">{dirty ? 'Unsaved changes' : 'Saved in ToolJet'}</div>
    </div>
  );
}

/* ----- versions, promote, release, share ----- */
export function VersionMenu({ env, released }) {
  return (
    <div className="u-versions" data-qs="versions">
      <div className="u-seg3">{ENVS.map((e, i) => <span data-on={i === env || undefined} key={e}>{e}</span>)}</div>
      <div className="u-versions__row">
        <Check size={16} color="#4368e3" />
        <span><b>v1</b>{released && <em>Released</em>}</span>
        {!released && <strong data-qs="action">{env === 2 ? 'Release' : 'Promote'}</strong>}
        <EllipsisVertical size={14} />
        <small>First version</small>
      </div>
      <div className="u-versions__foot"><span><Plus size={15} color="#4368e3" /> Create draft version</span></div>
    </div>
  );
}

export function ShareDialog() {
  return (
    <Dialog title="Share" width={660} className="u-dialog--share" footer={<span className="u-manage">Manage users</span>}>
      <div className="u-switch"><i /> Make application public</div>
      <b>Shareable app link</b>
      <div className="u-sharelink"><span>{HOST}/applications/</span><span>{APP_SLUG}</span><i><Copy size={15} /></i></div>
      <small>URL-friendly ‘slug’ consists of lowercase letters, numbers, and hyphens</small>
    </Dialog>
  );
}

const Loading = () => (
  <div className="u-loading"><i /><i /><i />{[0, 1, 2, 3, 4, 5].map((n) => <s key={n} />)}</div>
);

/**
 * The React Builder editor, drawn from its props. `tab` is the tab the
 * app shows, and `loading` draws the app as it opens.
 */
export default function Editor({ env = 0, code, edited, saved, menu, released, share, loading, open }) {
  const width = 1226 - (code ? 560 : 0);
  return (
    <div className="u-screen u-editor">
      <Header env={env} badge="React builder" checks>
        <span className="u-fit"><Maximize2 size={15} color="#acb2b9" /> Fit · {width - 32}</span>
        <span className="u-codebtn" data-qs="code-button" data-on={code || undefined}><Code size={16} /></span>
      </Header>
      <Rail />
      <div className="u-canvas" style={{ width }}><div data-qs="canvas">{loading ? <Loading /> : <SupportApp priority={saved} open={open} />}</div></div>
      {code && <CodePanel edited={edited} saved={saved} />}
      <Foot />
      {menu && <VersionMenu env={env} released={released} />}
      {share && <ShareDialog />}
    </div>
  );
}
