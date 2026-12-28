import React, { useEffect, useRef, useState } from 'react';
import { Cog, Database, Layers, Plug, Sparkles, Users } from 'lucide-react';
import Art from '../Quickstart/ui/art';
import Caption from '../PlatformOverview/Caption';

/*
 * What a self-hosted deployment is made of. `href` is the section of the page that covers it.
 * Rows sit inside a part (the server, PostgreSQL) and have their own text.
 */
const SAY = {
  users: 'Your users open ToolJet in a web browser, at the address you set in TOOLJET_HOST.',
  server: 'The ToolJet server is one Docker image. It serves the web app and its API, with PostgREST and a built-in Redis alongside.',
  postgrest: 'PostgREST provides the REST API for ToolJet Database.',
  bredis: 'With a single instance, the built-in Redis handles caching and sessions, so there is nothing else to run.',
  pg: 'PostgreSQL 16 holds two databases. Use the one in the Docker Compose setup, or a managed service such as Amazon RDS or Cloud SQL.',
  pgdb: 'The application database (PG_DB) stores your applications, users and settings, with data source credentials encrypted.',
  tjdb: 'TOOLJET_DB holds ToolJet Database: the tables you create in ToolJet.',
  redis: 'When you run more than one instance or separate workers, they share an external Redis 7 for caching, sessions and the workflow job queue.',
  workers: 'Workers are extra ToolJet containers with WORKER set to true. They process workflow jobs, and you can add more as your workflows grow.',
  data: 'When a query runs, the ToolJet server connects to your databases, APIs and services, wherever they are hosted.',
  ai: 'AI features go through a ToolJet AI server: the one ToolJet manages, which needs outbound access, or your own, so no request leaves your network.',
  infra: 'Everything inside the frame runs on your own infrastructure, so your applications and their data stay in your network.',
  docker: 'Docker: run every part on one server with Docker Compose, or try ToolJet with a single docker run command.',
  k8s: 'Kubernetes: run ToolJet on any cluster, with Helm, or on GKE, AKS, EKS and OpenShift.',
  aws: 'AWS: deploy from an AMI, on ECS or EKS, or from the AWS Marketplace.',
  azure: 'Azure: deploy on Azure Container Apps or AKS, or from the Azure Marketplace.',
  gcp: 'Google Cloud: deploy on Cloud Run or GKE.',
};

const NODES = {
  users: { title: 'Your users', sub: 'In a web browser', icon: Users, href: '#try' },
  redis: { title: 'Redis 7', sub: 'For more instances', icon: Layers, href: '#prepare' },
  workers: { title: 'Workers', sub: 'Run workflow jobs', icon: Cog, href: '#configure' },
  data: { title: 'Data sources', sub: 'Databases, APIs, services', icon: Plug, href: '#configure' },
  ai: { title: 'ToolJet AI server', sub: "ToolJet's or your own", icon: Sparkles, href: '#ai' },
};

const CHIPS = [['docker', 'Docker'], ['k8s', 'Kubernetes'], ['aws', 'AWS'], ['azure', 'Azure'], ['gcp', 'Google Cloud']];
const CHIP_IDS = CHIPS.map(([id]) => id);

const HINT = 'Point at any part of the deployment to read about it, or select it to go to its section.';
const ALL = Object.values(SAY);

/* Which parts each part belongs to: pointing at a row keeps its part lit, and the reverse. */
const FAMILY = { postgrest: 'server', bredis: 'server', pgdb: 'pg', tjdb: 'pg' };

/* What runs inside your infrastructure: pointing at the frame keeps these lit and dims only what is outside. */
const INSIDE = ['server', 'postgrest', 'bredis', 'pg', 'pgdb', 'tjdb', 'redis', 'workers'];

/* Two drawings of the same deployment, in their own pixels: one for wide screens, one for phones. */
const LAYOUTS = {
  wide: {
    w: 860,
    h: 470,
    frame: { x: 196, y: 30, w: 648, h: 324 },
    chips: { x: 540, y: 290, w: 290 },
    server: { x: 220, y: 62, w: 272, h: 232 },
    pg: { x: 540, y: 62, w: 290, h: 126 },
    nodes: {
      users: { x: 16, y: 146, w: 160 },
      redis: { x: 540, y: 208, w: 138 },
      workers: { x: 692, y: 208, w: 138 },
      data: { x: 196, y: 390, w: 158 },
      ai: { x: 368, y: 390, w: 174 },
    },
    edges: [
      ['M176 178H220', ['users', 'server']],
      ['M492 125H540', ['server', 'pg']],
      ['M492 240H540', ['server', 'redis']],
      ['M678 240H692', ['redis', 'workers']],
      ['M761 208V188', ['workers', 'pg']],
      ['M275 294V390', ['server', 'data']],
      ['M455 294V390', ['server', 'ai']],
    ],
  },
  phone: {
    w: 380,
    h: 790,
    frame: { x: 8, y: 102, w: 364, h: 568 },
    chips: { x: 20, y: 590, w: 340 },
    server: { x: 20, y: 126, w: 340, h: 220 },
    pg: { x: 20, y: 380, w: 340, h: 120 },
    nodes: {
      users: { x: 110, y: 16, w: 160 },
      redis: { x: 20, y: 520, w: 165 },
      workers: { x: 195, y: 520, w: 165 },
      data: { x: 20, y: 706, w: 165 },
      ai: { x: 195, y: 706, w: 165 },
    },
    edges: [
      ['M190 80V126', ['users', 'server']],
      ['M190 346V380', ['server', 'pg']],
      ['M20 300H14V552H20', ['server', 'redis']],
      ['M185 552H195', ['redis', 'workers']],
      ['M277 520V500', ['workers', 'pg']],
      ['M102 670V706', ['server', 'data']],
      ['M277 670V706', ['server', 'ai']],
    ],
  },
};

/**
 * A self-hosted deployment at a glance. Every part is lit and every connection flows.
 * Pointing at a part (or tabbing to it) shows what it does under the map and dims the rest.
 */
export default function DeployMap() {
  const box = useRef(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState(null);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const layout = width && width < 600 ? LAYOUTS.phone : LAYOUTS.wide;
  const group = FAMILY[hover] ?? hover;
  const lit = (id) => id === hover || id === group || FAMILY[id] === hover;
  const frame = hover === 'infra';
  // keep: a part inside the frame while the frame is pointed at, which stays as it is.
  const mark = (on, keep) => ({ 'data-on': (hover && on) || undefined, 'data-dim': (hover && !on && !keep) || undefined });
  const kept = (id) => frame && INSIDE.includes(id);
  const edgeLit = (ends) => (frame ? ends.every((end) => INSIDE.includes(end)) : ends.includes(group));
  // Pointer-over bubbles, so a row inside a part takes over from the part, and the part takes over again on the way out.
  const point = (id) => ({
    onPointerOver: (e) => { e.stopPropagation(); setHover(id); },
    onFocus: (e) => { e.stopPropagation(); setHover(id); },
    onBlur: () => setHover(null),
  });
  const place = (at) => ({ left: at.x, top: at.y, width: at.w, height: at.h ?? 64 });
  const infra = hover === 'infra' || CHIP_IDS.includes(hover);

  return (
    <figure className="po-map dp-map" aria-label="Map of a self-hosted ToolJet deployment">
      <div ref={box} className="po-map__frame" style={{ aspectRatio: `${layout.w} / ${layout.h}` }} onPointerLeave={() => setHover(null)}>
        <div className="po-map__world" data-ready={width ? '' : undefined} onPointerOver={() => setHover(null)} style={{ width: layout.w, height: layout.h, transform: `scale(${width / layout.w || 1})` }}>
          <svg className="po-map__edges" width={layout.w} height={layout.h} viewBox={`0 0 ${layout.w} ${layout.h}`} aria-hidden="true">
            {layout.edges.map(([d, ends]) => <path key={d} d={d} data-dim={(hover && !edgeLit(ends)) || undefined} />)}
          </svg>

          <div className="po-map__gov dp-map__infra" {...mark(infra)} {...point('infra')} style={place(layout.frame)}>
            <span>Your infrastructure</span>
          </div>

          <a href="#configure" className="po-node dp-part" {...mark(lit('server'), kept('server'))} {...point('server')} style={place(layout.server)}>
            <span className="dp-part__head"><Art name="logo" size={20} /><b>ToolJet server</b><code>tooljet/tooljet</code></span>
            <span className="dp-part__rows">
              <span className="dp-row dp-row--plain"><i /><b>Web app and API</b></span>
              <span className="dp-row" {...mark(hover === 'postgrest' || hover === 'server', frame)} {...point('postgrest')}><i /><b>PostgREST</b><small>For ToolJet Database</small></span>
              <span className="dp-row" {...mark(hover === 'bredis' || hover === 'server', frame)} {...point('bredis')}><i /><b>Built-in Redis</b><small>For one instance</small></span>
            </span>
          </a>

          <a href="#prepare" className="po-node dp-part" {...mark(lit('pg'), kept('pg'))} {...point('pg')} style={place(layout.pg)}>
            <span className="dp-part__head"><span className="dp-part__icon"><Database size={14} aria-hidden="true" /></span><b>PostgreSQL 16</b></span>
            <span className="dp-part__rows dp-part__rows--two">
              <span className="dp-row" {...mark(hover === 'pgdb' || hover === 'pg', frame)} {...point('pgdb')}><b>Application</b><code>PG_DB</code></span>
              <span className="dp-row" {...mark(hover === 'tjdb' || hover === 'pg', frame)} {...point('tjdb')}><b>ToolJet Database</b><code>TOOLJET_DB</code></span>
            </span>
          </a>

          {Object.entries(layout.nodes).map(([id, at]) => {
            const node = NODES[id];
            const Icon = node.icon;
            return (
              <a key={id} href={node.href} className="po-node" {...mark(hover === id, kept(id))} {...point(id)} style={place(at)}>
                <span className="po-node__icon"><Icon size={18} aria-hidden="true" /></span>
                <span className="po-node__text"><b>{node.title}</b><small>{node.sub}</small></span>
              </a>
            );
          })}

          <div className="po-map__chips dp-map__chips" style={{ left: layout.chips.x, top: layout.chips.y, width: layout.chips.w }}>
            <small>Runs on</small>
            {CHIPS.map(([id, label]) => (
              <a key={id} href="#deploy" className="po-chip" {...mark(hover === id || hover === 'infra')} {...point(id)}>{label}</a>
            ))}
          </div>
        </div>
      </div>
      <Caption text={hover ? SAY[hover] : HINT} lines={ALL} />
    </figure>
  );
}
