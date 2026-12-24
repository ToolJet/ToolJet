import React, { useEffect, useRef, useState } from 'react';
import {
  CodeXml, Database, LayoutDashboard, Sparkles, SquareTerminal, Table, Users, Workflow,
} from 'lucide-react';
import usePlay from './usePlay';
import Caption from './Caption';

/* What is on the map. `href` is the section of the page that covers it. */
const NODES = {
  ai: { title: 'ToolJet AI', sub: 'From a prompt', icon: Sparkles, href: '#build', say: 'ToolJet AI generates an application from a description in plain language.' },
  mcp: { title: 'Coding agents', sub: 'Through ToolJet MCP', icon: SquareTerminal, href: '#build', say: 'Coding agents such as Claude Code and Codex build applications through the ToolJet MCP server.' },
  visual: { title: 'Visual Builder', sub: 'Drag-and-drop canvas', icon: LayoutDashboard, href: '#build', say: 'Visual Builder: drag components onto a canvas and connect them to queries.' },
  react: { title: 'React Builder', sub: 'React and TypeScript', icon: CodeXml, href: '#build', say: 'React Builder: write the application in React and TypeScript, in ToolJet or in a local code editor.' },
  app: { title: 'Your application', href: '#build', say: 'However it is built, an application uses the same data sources, permissions and release process.' },
  data: { title: 'Data sources', sub: '100+ integrations', icon: Database, href: '#connect', say: 'Queries read and write data in more than 100 databases, APIs and services.' },
  tjdb: { title: 'ToolJet Database', sub: 'Built-in tables', icon: Table, href: '#connect', say: 'ToolJet Database keeps data in ToolJet, with no external database to set up.' },
  workflows: { title: 'Workflows', sub: 'With AI agents', icon: Workflow, href: '#automate', say: 'Workflows run multi-step automations, with AI agents that decide which tools to use.' },
  users: { title: 'Users', sub: 'Released applications', icon: Users, href: '#release', say: 'End users open the released version of an application.' },
};

const CHIPS = [
  ['env', 'Environments', '#release', 'Each saved version moves through development, staging and production before it is released.'],
  ['git', 'GitSync', '#release', 'GitSync keeps applications in a GitHub or GitLab repository.'],
  ['rbac', 'RBAC', '#control', 'Roles and groups decide who can build, edit and use each application.'],
  ['sso', 'SSO', '#control', 'Users sign in through SAML, OpenID Connect, LDAP, Google or GitHub.'],
  ['audit', 'Audit logs', '#control', 'Audit logs record who did what in the workspace.'],
];

/* Two drawings of the same map, in their own pixels: one for wide screens, one for phones. */
const LAYOUTS = {
  wide: {
    w: 860,
    h: 450,
    frame: { x: 200, y: 36, w: 470, h: 394 },
    chips: { x: 214, y: 384, w: 442 },
    nodes: {
      ai: { x: 16, y: 80, w: 150 },
      mcp: { x: 16, y: 180, w: 150 },
      visual: { x: 214, y: 80, w: 150 },
      react: { x: 214, y: 180, w: 150 },
      app: { x: 396, y: 64, w: 260, h: 196 },
      data: { x: 396, y: 296, w: 125, compact: true },
      tjdb: { x: 531, y: 296, w: 125, compact: true },
      workflows: { x: 214, y: 296, w: 150 },
      users: { x: 700, y: 130, w: 145 },
    },
    edges: [
      ['M166 112H214', 'build'], ['M166 212H214', 'build'], ['M186 112V212', 'build'],
      ['M364 112H396', 'build'], ['M364 212H396', 'build'],
      ['M458 260V296', 'connect'], ['M593 260V296', 'connect'],
      ['M364 328H396', 'automate'],
      ['M656 162H700', 'users'],
    ],
  },
  phone: {
    w: 380,
    h: 800,
    frame: { x: 8, y: 104, w: 364, h: 590 },
    chips: { x: 20, y: 606, w: 340 },
    nodes: {
      ai: { x: 20, y: 16, w: 165 },
      mcp: { x: 195, y: 16, w: 165 },
      visual: { x: 20, y: 140, w: 165 },
      react: { x: 195, y: 140, w: 165 },
      app: { x: 20, y: 240, w: 340, h: 150 },
      data: { x: 20, y: 426, w: 165 },
      tjdb: { x: 195, y: 426, w: 165 },
      workflows: { x: 20, y: 516, w: 340 },
      users: { x: 110, y: 720, w: 160 },
    },
    edges: [
      ['M102 80V140', 'build'], ['M277 80V140', 'build'], ['M102 110H277', 'build'],
      ['M102 204V240', 'build'], ['M277 204V240', 'build'],
      ['M102 390V426', 'connect'], ['M277 390V426', 'connect'],
      ['M102 516V490', 'automate'],
      ['M360 315H372V752H270', 'users'],
    ],
  },
};

/* The tour: what lights up, and what the caption says, one step at a time. */
const TOUR = [
  { say: 'Start from a description: ToolJet AI in the browser, or a coding agent through ToolJet MCP.', lit: ['ai', 'mcp'] },
  { say: 'The application is built in Visual Builder or React Builder.', lit: ['ai', 'mcp', 'visual', 'react', 'app'], edges: 'build' },
  { say: 'Queries connect it to data sources and to ToolJet Database.', lit: ['app', 'data', 'tjdb'], edges: 'connect' },
  { say: 'Workflows and AI agents automate the work around it.', lit: ['workflows', 'data'], edges: 'automate' },
  { say: 'Each version moves through development, staging and production.', lit: ['app', 'env', 'git'] },
  { say: 'Access control, SSO and audit logs cover everything in the workspace.', lit: ['rbac', 'sso', 'audit'], frame: true },
  { say: 'Users open the released application.', lit: ['app', 'users'], edges: 'users' },
  { say: 'Select any part of the map to read about it.', all: true },
];
const HOLDS = [2000, 2600, 2600, 2400, 2800, 2800, 2400, 3200];

export default function PlatformMap() {
  const box = useRef(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState(null);
  // The tour starts when the map scrolls into view, loops, and holds while the reader points at the map.
  const { frame, step, meter, waiting } = usePlay(TOUR.length - 1, HOLDS);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const layout = width && width < 600 ? LAYOUTS.phone : LAYOUTS.wide;
  const tour = TOUR[step];
  // Nothing is lit until the map is on screen, so the first step lights up in front of the reader.
  const lit = (id) => (hover ? hover === id : !waiting && (tour.all || tour.lit.includes(id)));
  const edgeOn = (stage) => !hover && !waiting && (tour.all || tour.edges === stage);
  // Moving the pointer onto a part selects it; the page scrolling under a resting pointer does not.
  const point = (id) => ({ onPointerMove: () => hover !== id && setHover(id), onPointerLeave: () => setHover(null), onFocus: () => setHover(id), onBlur: () => setHover(null) });
  const sayFor = (id) => NODES[id]?.say ?? CHIPS.find((c) => c[0] === id)?.[3];

  return (
    <figure {...frame} className="po-map" aria-label="Map of the ToolJet platform">
      <div ref={box} className="po-map__frame" style={{ aspectRatio: `${layout.w} / ${layout.h}` }}>
        <div className="po-map__world" data-ready={width ? '' : undefined} style={{ width: layout.w, height: layout.h, transform: `scale(${width / layout.w || 1})` }}>
          <svg className="po-map__edges" width={layout.w} height={layout.h} viewBox={`0 0 ${layout.w} ${layout.h}`} aria-hidden="true">
            {layout.edges.map(([d, stage]) => <path key={d} d={d} data-on={edgeOn(stage) || undefined} />)}
          </svg>

          <div className="po-map__gov" data-on={(!hover && !waiting && (tour.frame || tour.all)) || undefined} style={{ left: layout.frame.x, top: layout.frame.y, width: layout.frame.w, height: layout.frame.h }}>
            <span>Governance</span>
          </div>

          {Object.entries(layout.nodes).map(([id, at]) => {
            const node = NODES[id];
            const Icon = node.icon;
            const style = { left: at.x, top: at.y, width: at.w, height: at.h ?? 64 };
            if (id === 'app') {
              return (
                <a key={id} href={node.href} className="po-node po-node--app" data-on={lit(id) || undefined} style={style} {...point(id)}>
                  <span className="po-app__bar"><i /><i /><i /><b>{node.title}</b></span>
                  <span className="po-app__body">
                    <span className="po-app__stats"><i /><i /><i /></span>
                    <span className="po-app__rows"><i /><i /><i /><i /></span>
                  </span>
                </a>
              );
            }
            return (
              <a key={id} href={node.href} className="po-node" data-on={lit(id) || undefined} style={style} {...point(id)}>
                {!at.compact && <span className="po-node__icon"><Icon size={18} aria-hidden="true" /></span>}
                <span className="po-node__text"><b>{node.title}</b><small>{node.sub}</small></span>
              </a>
            );
          })}

          <div className="po-map__chips" style={{ left: layout.chips.x, top: layout.chips.y, width: layout.chips.w }}>
            {CHIPS.map(([id, label, href]) => (
              <a key={id} href={href} className="po-chip" data-on={lit(id) || undefined} {...point(id)}>{label}</a>
            ))}
          </div>
        </div>
      </div>
      <Caption text={hover ? sayFor(hover) : tour.say} lines={TOUR.map((t) => t.say)} meter={meter} />
    </figure>
  );
}
