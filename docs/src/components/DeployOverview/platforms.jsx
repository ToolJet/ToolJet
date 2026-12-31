import React, { useEffect, useState } from 'react';
import Link from '@docusaurus/Link';
import { Database, Layers, Network, RefreshCw, Route, Shield, ShieldCheck, Split, Table2, Users, Workflow } from 'lucide-react';
import { useVersionedHref } from '@site/src/components/DocBlocks';
import Art from '../Quickstart/ui/art';
import { Field, Output } from './kit';
import './platforms.css';

/* The deployment guides (Docker, DigitalOcean, AWS AMI, AWS ECS, Google Cloud Run, Azure
   Container Apps): what you set up, the variables to set, workers, and upgrade steps. */

/* ======================================================================
   What you set up: a map to point at
   ====================================================================== */

const HINT = 'Point at any part to see what it does.';

export const USERS = {
  id: 'users',
  icon: <Users size={18} />,
  title: 'Your users',
  sub: 'In a browser',
  say: 'People open ToolJet in a browser, at the address you set in TOOLJET_HOST.',
};

export const tooljet = ({ title = 'ToolJet', sub, chips = ['Server', 'PostgREST', 'Redis'], say } = {}) => ({
  id: 'tooljet',
  logo: true,
  title,
  sub,
  chips,
  say: say || 'The ToolJet container runs the server, which serves the web app and its API. It also starts PostgREST, which serves ToolJet Database, and the Redis that ToolJet uses.',
});

export const database = (title, sub, say) => ({
  id: 'db',
  icon: <Database size={18} />,
  title,
  sub,
  chips: ['PG_DB', 'TOOLJET_DB'],
  say: say || 'PostgreSQL holds two databases: PG_DB for your apps, users and settings, and TOOLJET_DB for the tables you create in ToolJet Database. ToolJet creates both the first time it starts.',
});

const POD = tooljet({ title: 'ToolJet pod', sub: 'Deployment, port 3000', say: 'One ToolJet pod runs the server, which serves the web app and its API. It also starts PostgREST and the Redis that ToolJet uses, and reads its settings from the tooljet-server Secret.' });
const WEB_PODS = { ...tooljet({ title: 'ToolJet pods', sub: 'Deployment, port 3000', chips: ['Server', 'PostgREST'], say: 'The ToolJet pods serve the web app and its API. With more than one pod, they use one shared Redis instead of the built-in one.' }), many: true };
const WORKER_PODS = { id: 'worker', icon: <Workflow size={18} />, title: 'Workers', sub: 'WORKER=true', many: true, say: 'Worker pods run the same image with WORKER=true, and take workflow jobs from the shared Redis. They’re optional.' };
const SHARED_REDIS_BOX = { id: 'redis', icon: <Layers size={18} />, title: 'Redis', sub: 'Shared by every pod', say: 'One Redis that every pod shares, so they can coordinate workflow jobs. Run it in the cluster, or use a managed Redis.' };

/* GKE, AKS, EKS and OpenShift: one pod, or more pods with a shared Redis. */
const PODS_TABS = [['one', 'One pod'], ['many', 'More pods']];
const morePods = (frame, entry, db, managed, fact) => ({
  flow: [USERS, { ...entry, chips: undefined }, { frame, items: [{ stack: [WEB_PODS, WORKER_PODS] }] }, { stack: [db, {
    id: 'redis',
    icon: <Layers size={18} />,
    title: 'Redis',
    sub: managed ? `In the cluster, or ${managed}` : 'In the cluster, or managed',
    say: `One Redis that every pod shares, so they can coordinate workflow jobs. Run it in the ${frame.startsWith('OpenShift') ? 'project' : 'cluster'} with redis.yaml, or use ${managed || 'a managed Redis'}, with maxmemory-policy set to noeviction.`,
  }] }],
  facts: [['Pods', 'ToolJet pods, and worker pods if you want them'], ['Redis', 'One, shared by every pod'], fact],
});

const MAPS = {
  docker: {
    tabs: [['built-in', 'PostgreSQL in Compose'], ['external', 'Your own PostgreSQL']],
    view: (tab) => (tab === 'external' ? {
      flow: [USERS, { frame: 'Your server · Docker Compose', items: [tooljet({ sub: 'Port 80' })] }, database('Your PostgreSQL 16', 'Such as Amazon RDS or Cloud SQL')],
      facts: [['Containers', 'One: ToolJet'], ['Your data', 'In your PostgreSQL, with its own backups'], ['Good for', 'Using a managed database you already run']],
    } : {
      flow: [USERS, { frame: 'Your server · Docker Compose', items: [
        tooljet({ sub: 'Port 80' }),
        database('PostgreSQL 16', 'postgres_data folder', 'A PostgreSQL 16 container keeps its files in the postgres_data folder, next to the Compose file. It holds PG_DB, for your apps, users and settings, and TOOLJET_DB, for the tables in ToolJet Database.'),
      ] }],
      facts: [['Containers', 'Two: ToolJet and PostgreSQL'], ['Your data', 'In the postgres_data folder, next to the Compose file'], ['Good for', 'One server, with nothing else to set up']],
    }),
  },
  digitalocean: {
    view: () => ({
      flow: [
        USERS,
        { id: 'firewall', icon: <Shield size={18} />, title: 'Cloud Firewall', sub: 'Ports 22, 80 and 443', say: 'A DigitalOcean Cloud Firewall lets in web traffic on ports 80 and 443, and SSH on port 22 from your own IP address only.' },
        { frame: 'Droplet · Ubuntu', items: [
          tooljet({ sub: 'Docker Compose' }),
          database('PostgreSQL 16', 'In Docker Compose', 'The Docker Compose setup runs PostgreSQL 16 in a second container on the Droplet, with your apps, users and ToolJet Database tables in it.'),
        ] },
      ],
      facts: [['Droplet', 'Ubuntu, with 2 vCPUs and 4 GB of memory or more'], ['Runs', 'The Docker Compose setup'], ['Open to everyone', 'Ports 80 and 443']],
    }),
  },
  ami: {
    view: () => ({
      flow: [
        USERS,
        { frame: 'EC2 instance · ToolJet AMI', items: [
          { id: 'proxy', icon: <ShieldCheck size={18} />, title: 'OpenResty', sub: 'Ports 80 and 443', chips: ['Let’s Encrypt'], say: 'OpenResty, a build of nginx, receives requests on ports 80 and 443. When TOOLJET_HOST starts with https://, it gets a TLS certificate from Let’s Encrypt for your domain.' },
          tooljet({ sub: 'systemd services', say: 'The ToolJet server, PostgREST and Redis run on the instance itself as systemd services, with no containers. The setup_app script starts them.' }),
        ] },
        database('Amazon RDS', 'PostgreSQL 16'),
      ],
      facts: [['Containers', 'None: ToolJet runs on the instance itself'], ['Region', 'Published in us-west-1, and you can copy it to yours'], ['Upgrade', 'Launch a new instance from a newer AMI']],
    }),
  },
  ecs: {
    tabs: [['one', 'One task'], ['many', 'Two or more tasks']],
    view: (tab) => {
      const alb = { id: 'alb', icon: <Split size={18} />, title: 'Load balancer', sub: 'Checks /api/health', say: 'An Application Load Balancer sends requests to ToolJet on port 3000, and checks /api/health to know which tasks are ready.' };
      const rds = database('Amazon RDS', 'PostgreSQL 16');
      if (tab === 'many') {
        return {
          flow: [USERS, alb, { frame: 'ECS on Fargate', items: [
            { ...tooljet({ title: 'ToolJet tasks', sub: 'Two or more, port 3000', chips: ['Server', 'PostgREST'], say: 'Each task runs the ToolJet server and its own PostgREST. With more than one task, they use one shared Redis instead of the built-in one.' }), many: true },
          ] }, { stack: [rds, { id: 'redis', icon: <Layers size={18} />, title: 'ElastiCache', sub: 'Redis, shared', say: 'Amazon ElastiCache for Redis, shared by every task so they can coordinate workflow jobs. Set its maxmemory-policy to noeviction.' }] }],
          facts: [['Task size', '1 vCPU and 4 GB of memory each'], ['Redis', 'Amazon ElastiCache, shared by every task'], ['Health check', '/api/health, with a 900-second grace period']],
        };
      }
      return {
        flow: [USERS, alb, { frame: 'ECS on Fargate', items: [tooljet({ title: 'ToolJet task', sub: 'Port 3000' })] }, rds],
        facts: [['Task size', '1 vCPU and 4 GB of memory'], ['Container port', '3000'], ['Redis', 'Built into the task']],
      };
    },
  },
  'google-cloud-run': {
    view: () => ({
      flow: [USERS, { frame: 'Cloud Run service', items: [tooljet({ sub: 'Port 3000, one instance' })] }, database('Cloud SQL', 'PostgreSQL 16')],
      facts: [['Container port', '3000'], ['Instances', 'One, unless you add a shared Redis'], ['Resources', '1 CPU and 4 GiB of memory']],
    }),
  },
  'azure-container': {
    view: () => ({
      flow: [
        USERS,
        { frame: 'Container app', items: [
          tooljet({ sub: 'Ingress on port 3000', chips: ['Server', 'Redis'], say: 'Container Apps ingress sends requests to the ToolJet container on port 3000. It runs the server, which serves the web app and its API, and the Redis that ToolJet uses.' }),
          { id: 'postgrest', icon: <Table2 size={18} />, title: 'PostgREST', sub: 'Port 3002', say: 'A second container in the same app runs PostgREST, which serves ToolJet Database. ToolJet reaches it at 127.0.0.1:3002.' },
        ] },
        database('Azure Database', 'for PostgreSQL 16'),
      ],
      facts: [['Containers', 'ToolJet and PostgREST, in one app'], ['Ingress port', '3000'], ['Network', 'The app and PostgreSQL in one virtual network']],
    }),
  },
  kubernetes: {
    tabs: [['one', 'One pod'], ['many', 'More pods']],
    view: (tab) => {
      const ingress = { id: 'ingress', icon: <Network size={18} />, title: 'Ingress', sub: 'Your ingress controller', say: 'Your ingress controller, such as ingress-nginx, sends requests for your domain to the tooljet Service, and can handle HTTPS.' };
      const db = database('PostgreSQL 16', 'In or outside the cluster');
      if (tab === 'many') {
        return {
          flow: [USERS, { frame: 'Your cluster', items: [{ stack: [WEB_PODS, WORKER_PODS] }, SHARED_REDIS_BOX] }, db],
          facts: [['Pods', 'ToolJet pods, and worker pods if you want them'], ['Redis', 'One, shared by every pod'], ['Why', 'The pods coordinate workflow jobs through one Redis']],
        };
      }
      return {
        flow: [USERS, ingress, { frame: 'Your cluster', items: [POD] }, db],
        facts: [['Pods', 'One, with Redis built in'], ['Container port', '3000'], ['Settings', 'In the tooljet-server Secret']],
      };
    },
  },
  'kubernetes-gke': {
    tabs: PODS_TABS,
    view: (tab) => {
      const lb = { id: 'lb', icon: <Split size={18} />, title: 'Load balancer', sub: 'GKE Ingress, static IP', chips: ['Managed certificate'], say: 'GKE Ingress creates a Google Cloud load balancer at your static IP address, with a Google-managed certificate for your domain.' };
      const db = database('Cloud SQL', 'PostgreSQL 16');
      if (tab === 'many') return morePods('GKE cluster', lb, db, 'Memorystore for Redis', ['Address', 'A reserved global static IP']);
      return {
        flow: [USERS, lb, { frame: 'GKE cluster', items: [POD] }, db],
        facts: [['Address', 'A reserved global static IP'], ['HTTPS', 'A Google-managed certificate'], ['Health check', 'From the pod’s readiness probe, /api/health']],
      };
    },
  },
  'kubernetes-aks': {
    tabs: PODS_TABS,
    view: (tab) => {
      const lb = { id: 'lb', icon: <Split size={18} />, title: 'Load balancer', sub: 'Static public IP', say: 'A Service of type LoadBalancer gives ToolJet an Azure load balancer at a static public IP address.' };
      const db = database('Azure Database', 'for PostgreSQL 16');
      if (tab === 'many') return morePods('AKS cluster', lb, db, 'Azure Managed Redis', ['Address', 'A static public IP']);
      return {
        flow: [USERS, lb, { frame: 'AKS cluster', items: [POD] }, db],
        facts: [['Address', 'A static public IP'], ['Database', 'Azure Database for PostgreSQL flexible server'], ['HTTPS', 'Add an ingress controller in front']],
      };
    },
  },
  'kubernetes-eks': {
    tabs: PODS_TABS,
    view: (tab) => {
      const lb = { id: 'alb', icon: <Split size={18} />, title: 'Load balancer', sub: 'AWS Load Balancer Controller', say: 'The AWS Load Balancer Controller creates an Application Load Balancer from the Ingress, with your ACM certificate, and checks /api/health.' };
      const db = database('Amazon RDS', 'PostgreSQL 16');
      if (tab === 'many') return morePods('EKS cluster', lb, db, 'Amazon ElastiCache', ['Load balancer', 'An Application Load Balancer, from the Ingress']);
      return {
        flow: [USERS, lb, { frame: 'EKS cluster', items: [POD] }, db],
        facts: [['Load balancer', 'An Application Load Balancer, from the Ingress'], ['HTTPS', 'Your certificate in AWS Certificate Manager'], ['Database', 'Amazon RDS, over SSL']],
      };
    },
  },
  openshift: {
    tabs: PODS_TABS,
    view: (tab) => {
      const route = { id: 'route', icon: <Route size={18} />, title: 'Route', sub: 'TLS at the edge', say: 'An OpenShift Route gives ToolJet its address, and the router handles HTTPS.' };
      const db = database('PostgreSQL 16', 'In or outside the cluster');
      if (tab === 'many') return morePods('OpenShift project', route, db, null, ['Address', 'A Route, with TLS at the edge']);
      return {
        flow: [USERS, route, { frame: 'OpenShift project', items: [POD] }, db],
        facts: [['Address', 'A Route, with TLS at the edge'], ['Runs as', 'Any user ID, which the image supports'], ['Settings', 'In the tooljet-server Secret']],
      };
    },
  },
  helm: {
    tabs: [['chart', 'PostgreSQL in the chart'], ['external', 'Your own PostgreSQL']],
    view: (tab) => {
      const web = tooljet({ sub: 'Deployment, port 3000', chips: ['Server'], say: 'The tooljet Deployment serves the web app and its API, behind the tooljet Service on port 80.' });
      const worker = { id: 'worker', icon: <Workflow size={18} />, title: 'Worker', sub: 'Always added', say: 'The chart always adds a worker Deployment with WORKER=true, with as many pods as the ToolJet Deployment. It runs workflow jobs.' };
      const postgrest = { id: 'postgrest', icon: <Table2 size={18} />, title: 'PostgREST', sub: 'Its own Deployment', say: 'PostgREST runs in a Deployment of its own, and serves ToolJet Database.' };
      const redis = { id: 'redis', icon: <Layers size={18} />, title: 'Redis', sub: 'From the chart', say: 'The chart’s Redis, which the ToolJet and worker pods share to coordinate workflow jobs. Turn it on with redis.enabled.' };
      const pods = [{ stack: [web, worker] }, { stack: [postgrest, redis] }];
      return tab === 'external' ? {
        flow: [USERS, { frame: 'Helm release · tooljet', items: pods }, database('Your PostgreSQL 16', 'Such as RDS or Cloud SQL')],
        facts: [['Chart', 'tooljet, from tooljet.github.io/helm-charts'], ['Your data', 'In your PostgreSQL, with its own backups'], ['Redis', 'Turn on the chart’s Redis, so the pods share one']],
      } : {
        flow: [USERS, { frame: 'Helm release · tooljet', items: [...pods, database('PostgreSQL', 'From the chart', 'The chart’s PostgreSQL holds PG_DB and TOOLJET_DB. For production, use your own PostgreSQL, with backups.')] }],
        facts: [['Chart', 'tooljet, from tooljet.github.io/helm-charts'], ['Required values', 'lockbox_key, secret_key_base and PGRST_JWT_SECRET'], ['Redis', 'Turn on the chart’s Redis, so the pods share one']],
      };
    },
  },
};

/* Every box in a flow, frames and stacks opened up. */
const boxesOf = (items) => items.flatMap((item) => (item.frame ? boxesOf(item.items) : item.stack ? item.stack : [item]));
/* How much width each part takes: a stack of boxes needs a little more than one box. */
const STACK_GROW = 1.3;
/* The frame's padding and border, and each line inside it, in px: the frame gets them on top of its share,
   so the boxes inside it come out as wide as the boxes outside. */
const FRAME_EDGES = 27;
const WIRE = 40;
/* A box's own padding and border: every box and stack starts from it, then takes its share. */
const BOX_EDGES = 18;
/* How many columns a flow has side by side: each part, and each part inside a frame. */
const colsOf = (items) => items.reduce((n, item) => n + (item.frame ? item.items.length : 1), 0);
const weightOf = (items) => items.reduce((n, item) => n + (item.frame ? weightOf(item.items) : item.stack ? STACK_GROW : 1), 0);

/** What a deployment is made of. Point at a part to read what it does. */
export function PlatformMap({ platform, map: given }) {
  const map = given || MAPS[platform];
  const [tab, setTab] = useState(map.tabs ? map.tabs[0][0] : null);
  const [hover, setHover] = useState(null);
  const view = map.view(tab);

  const say = boxesOf(view.flow).find((b) => b.id === hover)?.say || HINT;
  // Every caption the map can show, in one cell, so the caption keeps its height.
  const views = map.tabs ? map.tabs.map(([id]) => map.view(id)) : [view];
  const all = [...new Set([HINT, ...views.flatMap((v) => boxesOf(v.flow).map((b) => b.say))])];

  const point = (id) => ({ onPointerEnter: () => setHover(id), onPointerLeave: () => setHover(null), onFocus: () => setHover(id), onBlur: () => setHover(null) });

  const box = (b) => (
    <span key={b.id} className="pm-box" data-many={b.many || undefined} tabIndex={0} data-on={hover === b.id || undefined} data-dim={(hover && hover !== b.id) || undefined} {...point(b.id)}>
      <i>{b.logo ? <Art name="logo" size={20} /> : b.icon}</i>
      <b>{b.title}</b>
      {b.sub && <small>{b.sub}</small>}
      {b.chips && <span className="pm-chips">{b.chips.map((c) => <em key={c}>{c}</em>)}</span>}
    </span>
  );
  const items = (list) => list.flatMap((item, i) => [
    i > 0 && <span key={`wire-${i}`} className="pm-wire" aria-hidden="true" />,
    item.frame ? (
      <div key={item.frame} className="pm-frame" style={{ flexGrow: weightOf(item.items), flexBasis: FRAME_EDGES + (WIRE + BOX_EDGES) * item.items.length - WIRE }}>
        <b className="pm-frame__label">{item.frame}</b>
        <div className="pm-frame__row">{items(item.items)}</div>
      </div>
    ) : item.stack ? (
      <div key="stack" className="pm-stack" style={{ flexGrow: STACK_GROW, flexBasis: BOX_EDGES }}>{item.stack.map(box)}</div>
    ) : box(item),
  ]).filter(Boolean);

  return (
    <div className="po-map dp-ai pm">
      {map.tabs && (
        <div className="dp-ai__tabs" role="tablist" aria-label="Ways to set it up">
          {map.tabs.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>
          ))}
        </div>
      )}
      <div className="pm-flow" key={tab || 'flow'} data-cols={colsOf(view.flow)}>{items(view.flow)}</div>
      <p className="pm-say" role="status">
        {all.map((line) => <span key={line} aria-hidden={line !== say} data-on={line === say || undefined}>{line}</span>)}
      </p>
      <dl className="dp-ai__facts">
        {view.facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
    </div>
  );
}

/* ======================================================================
   The variables to set: a builder
   ====================================================================== */

const hex = (bytes) => {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
};
/* Passwords are never generated: people type their own, or replace these. */
const DB_PASS = '<your-database-password>';
const REDIS_PASS = '<your-redis-password>';
/* Characters that a .env file, or the shell that reads it, would change. */
const ENV_UNSAFE = /[$\s'"`\\]/;

const IMAGE = 'tooljet/tooljet:ee-lts-latest';
const RDS_BUNDLE = '/home/appuser/certs/global-bundle.pem';

const SETUP = {
  docker: { compose: true, hostHint: 'db.example.com' },
  ami: { ami: true, ssl: 'rds', bundle: '/home/ubuntu/certs/global-bundle.pem', hostHint: 'tooljet-db.abc123xyz.us-west-1.rds.amazonaws.com' },
  ecs: { ssl: 'rds', bundle: RDS_BUNDLE, json: true, hostHint: 'tooljet-db.abc123xyz.us-east-1.rds.amazonaws.com' },
  'google-cloud-run': { hostHint: '10.20.0.3', label: 'Variables & Secrets' },
  'azure-container': { ssl: 'require', sidecar: true, hostHint: 'tooljet-db.postgres.database.azure.com' },
  kubernetes: { kube: 'nginx', hostHint: 'postgres.example.com' },
  'kubernetes-gke': { kube: 'gke', hostHint: '10.20.0.3' },
  'kubernetes-aks': { kube: 'aks', ssl: 'require', hostHint: 'tooljet-db.postgres.database.azure.com' },
  'kubernetes-eks': { kube: 'alb', ssl: 'rds', bundle: RDS_BUNDLE, hostHint: 'tooljet-db.abc123xyz.us-east-1.rds.amazonaws.com' },
  openshift: { kube: 'route', hostHint: 'postgresql.my-project.svc' },
};

/* Characters setup_app can't take in a password: it puts the password in a URL as it is. */
const AMI_UNSAFE = /[@:/#?%\s]/;

const envText = (entries) => entries
  .map(([k, v], i) => (k === '#' ? `${i ? '\n' : ''}# ${v}` : `${k}=${v}`))
  .join('\n');

const jsonText = (entries) => {
  const rows = entries.filter(([k]) => k !== '#').map(([k, v]) => `  { "name": ${JSON.stringify(k)}, "value": ${JSON.stringify(v)} }`);
  return `"environment": [\n${rows.join(',\n')}\n]`;
};

const composeText = (builtIn) => [
  'services:',
  '  tooljet:',
  `    image: ${IMAGE}`,
  '    platform: linux/amd64',
  '    restart: always',
  '    env_file: .env',
  '    environment:',
  '      PORT: "80"',
  '    ports:',
  '      - "80:80"',
  '    command: npm run start:prod',
  ...(builtIn ? [
    '    depends_on:',
    '      - postgres',
    '',
    '  postgres:',
    '    image: postgres:16',
    '    restart: always',
    '    environment:',
    '      POSTGRES_USER: ${PG_USER}',
    '      POSTGRES_PASSWORD: ${PG_PASS}',
    '    volumes:',
    '      - ./postgres_data:/var/lib/postgresql/data',
  ] : []),
].join('\n');

/* ---------- Kubernetes manifests ---------- */

const KUBE = ['kubernetes', 'kubernetes-gke', 'kubernetes-aks', 'kubernetes-eks', 'openshift'];
const q = (v) => JSON.stringify(v);
const yamlLines = (entries, indent = '  ') => entries.map(([k, v], i) => (k === '#' ? `${i ? '\n' : ''}${indent}# ${v}` : `${indent}${k}: ${q(v)}`));

const kubeSecret = (entries) => [
  'apiVersion: v1',
  'kind: Secret',
  'metadata:',
  '  name: tooljet-server',
  'type: Opaque',
  'stringData:',
  ...yamlLines(entries),
].join('\n');

const container = (name) => [
  `        - name: ${name}`,
  `          image: ${IMAGE}`,
  '          imagePullPolicy: Always',
  '          args: ["npm", "run", "start:prod"]',
  '          envFrom:',
  '            - secretRef:',
  '                name: tooljet-server',
];
const resources = [
  '          resources:',
  '            requests:',
  '              cpu: "1"',
  '              memory: 4Gi',
  '            limits:',
  '              memory: 4Gi',
];

const kubeApp = (kind) => [
  'apiVersion: apps/v1',
  'kind: Deployment',
  'metadata:',
  '  name: tooljet',
  'spec:',
  '  replicas: 1',
  '  strategy:',
  '    type: Recreate',
  '  selector:',
  '    matchLabels:',
  '      app: tooljet',
  '  template:',
  '    metadata:',
  '      labels:',
  '        app: tooljet',
  '    spec:',
  '      containers:',
  ...container('tooljet'),
  '          ports:',
  '            - containerPort: 3000',
  ...resources,
  '          # The first start sets up the databases: allow up to 15 minutes.',
  '          startupProbe:',
  '            httpGet:',
  '              path: /api/health',
  '              port: 3000',
  '            periodSeconds: 10',
  '            failureThreshold: 90',
  '          readinessProbe:',
  '            httpGet:',
  '              path: /api/health',
  '              port: 3000',
  '            periodSeconds: 10',
  '---',
  'apiVersion: v1',
  'kind: Service',
  'metadata:',
  '  name: tooljet',
  ...(kind === 'gke' ? ['  annotations:', `    cloud.google.com/neg: '{"ingress": true}'`] : []),
  ...(kind === 'aks' ? [
    '  annotations:',
    '    service.beta.kubernetes.io/azure-load-balancer-resource-group: <resource-group-of-the-ip>',
    '    service.beta.kubernetes.io/azure-pip-name: tooljet-ip',
  ] : []),
  'spec:',
  `  type: ${kind === 'aks' ? 'LoadBalancer' : 'ClusterIP'}`,
  '  selector:',
  '    app: tooljet',
  '  ports:',
  '    - port: 80',
  '      targetPort: 3000',
].join('\n');

const backend = (indent) => [
  `${indent}service:`,
  `${indent}  name: tooljet`,
  `${indent}  port:`,
  `${indent}    number: 80`,
];
const hostRule = (host) => [
  '  rules:',
  ...(host ? [`    - host: ${host}`, '      http:'] : ['    - http:']),
  '        paths:',
  '          - path: /',
  '            pathType: Prefix',
  '            backend:',
  ...backend('              '),
];

/* How people reach the tooljet Service, for each platform. */
const kubeExpose = (kind, host, https) => {
  if (kind === 'gke') {
    return [
      ...(https && host ? ['apiVersion: networking.gke.io/v1', 'kind: ManagedCertificate', 'metadata:', '  name: tooljet-cert', 'spec:', '  domains:', `    - ${host}`, '---'] : []),
      'apiVersion: networking.k8s.io/v1',
      'kind: Ingress',
      'metadata:',
      '  name: tooljet',
      '  annotations:',
      '    kubernetes.io/ingress.class: gce',
      '    kubernetes.io/ingress.global-static-ip-name: tooljet-ip',
      ...(https && host ? ['    networking.gke.io/managed-certificates: tooljet-cert'] : []),
      'spec:',
      '  defaultBackend:',
      ...backend('    '),
    ].join('\n');
  }
  if (kind === 'alb') {
    return [
      'apiVersion: networking.k8s.io/v1',
      'kind: Ingress',
      'metadata:',
      '  name: tooljet',
      '  annotations:',
      '    alb.ingress.kubernetes.io/scheme: internet-facing',
      '    alb.ingress.kubernetes.io/target-type: ip',
      '    alb.ingress.kubernetes.io/healthcheck-path: /api/health',
      ...(https ? [
        `    alb.ingress.kubernetes.io/listen-ports: '[{"HTTP": 80}, {"HTTPS": 443}]'`,
        '    alb.ingress.kubernetes.io/ssl-redirect: "443"',
        '    alb.ingress.kubernetes.io/certificate-arn: <your-acm-certificate-arn>',
      ] : []),
      'spec:',
      '  ingressClassName: alb',
      ...hostRule(host),
    ].join('\n');
  }
  if (kind === 'route') {
    return [
      'apiVersion: route.openshift.io/v1',
      'kind: Route',
      'metadata:',
      '  name: tooljet',
      'spec:',
      ...(host ? [`  host: ${host}`] : []),
      '  to:',
      '    kind: Service',
      '    name: tooljet',
      '  port:',
      '    targetPort: 3000',
      ...(https ? ['  tls:', '    termination: edge', '    insecureEdgeTerminationPolicy: Redirect'] : []),
    ].join('\n');
  }
  return [
    'apiVersion: networking.k8s.io/v1',
    'kind: Ingress',
    'metadata:',
    '  name: tooljet',
    'spec:',
    '  ingressClassName: nginx',
    ...(https && host ? ['  tls:', '    - hosts:', `        - ${host}`, '      secretName: tooljet-tls'] : []),
    ...hostRule(host),
  ].join('\n');
};

const EXPOSE_FILE = { gke: 'ingress.yaml', alb: 'ingress.yaml', route: 'route.yaml', nginx: 'ingress.yaml' };

/** Files to copy, one at a time, picked by name. */
export function Files({ files }) {
  const [at, setAt] = useState(0);
  const file = files[Math.min(at, files.length - 1)];
  return (
    <div className="pm-files">
      <span className="dp-choice__options pm-files__tabs" role="tablist" aria-label="Files">
        {files.map((f, i) => (
          <button key={f.name} type="button" role="tab" aria-selected={f === file} onClick={() => setAt(i)}>{f.name}</button>
        ))}
      </span>
      <Output label={file.name} text={file.text} lang="yaml" />
    </div>
  );
}

/**
 * Type your address and database, and get the variables to set, in the form the platform
 * takes them. Secrets are generated in the browser.
 */
export function SetupBuilder({ platform }) {
  const cfg = SETUP[platform];
  const subpathHref = useVersionedHref('/docs/setup/tooljet-subpath');
  const [db, setDb] = useState('built-in');
  const [address, setAddress] = useState('https://tooljet.example.com');
  const [pg, setPg] = useState({ host: '', port: '5432', user: '', pass: '', app: 'tooljet_production', tj: 'tooljet_db' });
  const [ssl, setSsl] = useState(Boolean(cfg.ssl));
  const [worker, setWorker] = useState(true);
  const [format, setFormat] = useState('env');
  const [dbPass, setDbPass] = useState('');
  const [keys, setKeys] = useState({ lockbox: '', secret: '', jwt: '' });
  const fresh = () => setKeys({ lockbox: hex(32), secret: hex(64), jwt: hex(32) });
  useEffect(fresh, []);

  const builtIn = cfg.compose && db === 'built-in';
  const set = (key) => (e) => setPg({ ...pg, [key]: e.target.value });

  /* The address: TOOLJET_HOST is its origin, and a path becomes SUB_PATH. */
  let origin = address.trim();
  let subPath = null;
  let addressBad = false;
  try {
    const u = new URL(address.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('protocol');
    origin = u.origin;
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts.length) subPath = `/${parts.join('/')}/`;
  } catch (e) {
    addressBad = true;
  }
  let hostName = '';
  let https = false;
  try {
    const u = new URL(origin);
    https = u.protocol === 'https:';
    // An Ingress or Route needs a DNS name, so an IP address gets no host rule.
    hostName = /^[\d.]+$|^\[/.test(u.hostname) ? '' : u.hostname;
  } catch (e) { /* not an address yet */ }

  const P = builtIn
    ? { host: 'postgres', port: '5432', user: 'postgres', pass: dbPass, app: 'tooljet_production', tj: 'tooljet_db' }
    : pg;
  const host = P.host.trim() || '<postgresql-host>';
  const user = P.user.trim() || '<username>';
  const pass = P.pass || (builtIn ? DB_PASS : '<password>');
  const port = P.port.trim() || '5432';
  const app = P.app.trim() || 'tooljet_production';
  const tj = cfg.ami ? 'tooljet_db' : (P.tj.trim() || 'tooljet_db');
  const envUnsafe = Boolean(cfg.compose) && ENV_UNSAFE.test(P.pass);
  const sameDb = !builtIn && app === tj;
  const portBad = !/^\d{1,5}$/.test(port);
  const amiUnsafe = cfg.ami && AMI_UNSAFE.test(P.pass);
  const portLines = (name) => (port !== '5432' && !portBad ? [[name, port]] : []);
  const uri = `postgres://${P.user.trim() ? encodeURIComponent(P.user.trim()) : user}:${P.pass ? encodeURIComponent(P.pass) : pass}@${host}:${port}/${tj}`;

  const top = [['TOOLJET_HOST', origin], ...(subPath ? [['SUB_PATH', subPath]] : [])];
  const sslLines = ssl ? [['#', 'SSL'], ['PGSSLMODE', 'require'], ...(cfg.ssl === 'rds' ? [['NODE_EXTRA_CA_CERTS', cfg.bundle]] : [])] : [];
  const workerLines = worker ? [['#', 'Workflows and background jobs'], ['WORKER', 'true']] : [];

  const entries = cfg.ami ? [
    ...top,
    ['#', 'Your PostgreSQL'],
    ['PG_HOST', host], ['PG_USER', user], ['PG_PASS', pass], ['PG_DB', app],
    ...sslLines,
    ...workerLines,
  ] : [
    ...top,
    ['LOCKBOX_MASTER_KEY', keys.lockbox],
    ['SECRET_KEY_BASE', keys.secret],
    ['#', builtIn ? 'PostgreSQL, the postgres service' : 'Application database'],
    ['PG_HOST', host], ...portLines('PG_PORT'), ['PG_USER', user], ['PG_PASS', pass], ['PG_DB', app],
    ['#', 'ToolJet Database'],
    ['TOOLJET_DB', tj], ['TOOLJET_DB_HOST', host], ...portLines('TOOLJET_DB_PORT'), ['TOOLJET_DB_USER', user], ['TOOLJET_DB_PASS', pass],
    ...(cfg.sidecar ? [
      ['#', 'PostgREST, in its own container'],
      ['PGRST_HOST', '127.0.0.1:3002'],
      ['PGRST_JWT_SECRET', keys.jwt],
    ] : [
      ['#', 'PostgREST, started inside the ToolJet container'],
      ['PGRST_HOST', 'localhost:3001'],
      ['PGRST_SERVER_PORT', '3001'],
      ['PGRST_JWT_SECRET', keys.jwt],
      ['PGRST_DB_URI', uri],
    ]),
    ...sslLines,
    ...workerLines,
  ];
  const postgrest = [
    ['PGRST_SERVER_PORT', '3002'],
    ['PGRST_DB_URI', uri],
    ['PGRST_JWT_SECRET', keys.jwt],
    ['PGRST_DB_PRE_CONFIG', 'postgrest.pre_config'],
    ['PGRST_LOG_LEVEL', 'info'],
  ];

  const formatChoice = cfg.json && (
    <span className="dp-choice__options pm-format" role="radiogroup" aria-label="Format">
      {[['env', 'Key and value'], ['json', 'JSON']].map(([id, label]) => (
        <button key={id} type="button" role="radio" aria-checked={format === id} onClick={() => setFormat(id)}>{label}</button>
      ))}
    </span>
  );

  return (
    <div className="dp-build pm-build">
      {cfg.compose && (
        <div className="dp-choice">
          <span className="dp-choice__label" id="pm-db-label">Database</span>
          <span className="dp-choice__options" role="radiogroup" aria-labelledby="pm-db-label">
            {[['built-in', 'PostgreSQL in Compose'], ['external', 'Your own PostgreSQL']].map(([id, label]) => (
              <button key={id} type="button" role="radio" aria-checked={db === id} onClick={() => setDb(id)}>{label}</button>
            ))}
          </span>
        </div>
      )}

      <div className="pm-form">
        <Field
          label="Where your users will open ToolJet"
          span={6}
          hint={addressBad ? 'Start with http:// or https://' : subPath ? <>Has a path, so it adds <code>SUB_PATH</code>. See <Link to={subpathHref}>Subpath</Link>.</> : undefined}
          bad={addressBad}
        >
          <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="https://tooljet.example.com" spellCheck={false} data-bad={addressBad || undefined} />
        </Field>
        {builtIn && (
          <Field label="Database password" span={6} hint={envUnsafe ? 'Avoid $, quotes, backslashes and spaces' : 'Choose one for the postgres user'} bad={envUnsafe}>
            <input value={dbPass} onChange={(e) => setDbPass(e.target.value)} type="password" autoComplete="new-password" placeholder="Your preferred password" data-bad={envUnsafe || undefined} />
          </Field>
        )}
        {!builtIn && (
          <>
            <Field label="PostgreSQL host" span={cfg.ami ? 6 : 4}><input value={pg.host} onChange={set('host')} placeholder={cfg.hostHint} spellCheck={false} /></Field>
            {!cfg.ami && (
              <Field label="Port" span={2} hint={portBad ? 'Numbers only' : undefined} bad={portBad}>
                <input value={pg.port} onChange={set('port')} inputMode="numeric" data-bad={portBad || undefined} />
              </Field>
            )}
            <Field label="Username" span={3}><input value={pg.user} onChange={set('user')} autoComplete="off" spellCheck={false} /></Field>
            <Field label="Password" span={3} hint={amiUnsafe ? 'Avoid @ : / # ? % and spaces' : envUnsafe ? 'Avoid $, quotes, backslashes and spaces' : undefined} bad={amiUnsafe || envUnsafe}>
              <input value={pg.pass} onChange={set('pass')} type="password" autoComplete="new-password" data-bad={amiUnsafe || envUnsafe || undefined} />
            </Field>
            <Field label="App database" span={cfg.ami ? 6 : 3}><input value={pg.app} onChange={set('app')} spellCheck={false} /></Field>
            {!cfg.ami && (
              <Field label="ToolJet Database" span={3} hint={sameDb ? 'Use a different name' : undefined} bad={sameDb}>
                <input value={pg.tj} onChange={set('tj')} spellCheck={false} data-bad={sameDb || undefined} />
              </Field>
            )}
          </>
        )}
      </div>

      <div className="pm-opts">
        {cfg.ssl && (
          <label className="pm-check">
            <input type="checkbox" checked={ssl} onChange={(e) => setSsl(e.target.checked)} />
            <span>{cfg.ssl === 'rds' ? 'Connect to Amazon RDS over SSL' : 'Connect over SSL'}</span>
          </label>
        )}
        <label className="pm-check">
          <input type="checkbox" checked={worker} onChange={(e) => setWorker(e.target.checked)} />
          <span>Run workflows and background jobs in this {cfg.kube ? 'pod' : 'container'}</span>
        </label>
      </div>

      {cfg.kube ? (
        <Files files={[
          { name: 'tooljet-secret.yaml', text: kubeSecret(entries) },
          { name: 'tooljet.yaml', text: kubeApp(cfg.kube) },
          ...(cfg.kube === 'aks' ? [] : [{ name: EXPOSE_FILE[cfg.kube], text: kubeExpose(cfg.kube, hostName, https) }]),
        ]} />
      ) : <>
      {cfg.compose && <Output label="docker-compose.yaml" text={composeText(builtIn)} lang="yaml" />}
      {cfg.sidecar ? (
        <>
          <Output label="ToolJet container" text={envText(entries)} />
          <Output label="PostgREST container" text={envText(postgrest)} />
        </>
      ) : (
        <Output
          label={cfg.compose ? '.env' : cfg.ami ? 'Set these in ~/app/.env' : format === 'json' ? 'Task definition' : cfg.label || 'Environment variables'}
          text={format === 'json' && cfg.json ? jsonText(entries) : envText(entries)}
        >
          {formatChoice}
        </Output>
      )}
      </>}

      <p className="pm-note">
        <span>
          {cfg.ami
            ? <>The <code>setup_app</code> script fills in the rest for you: <code>LOCKBOX_MASTER_KEY</code>, <code>SECRET_KEY_BASE</code>, <code>PGRST_JWT_SECRET</code>, the <code>TOOLJET_DB</code> variables and <code>PGRST_DB_URI</code>.</>
            : <>The keys are generated in your browser and never leave it. Keep <code>LOCKBOX_MASTER_KEY</code> safe: it encrypts your data source credentials.{builtIn && !dbPass && <> Type a database password above, or replace <code>{DB_PASS}</code> wherever it appears.</>}</>}
        </span>
        {!cfg.ami && (
          <button type="button" className="pm-note__new" onClick={fresh}>
            <RefreshCw size={13} aria-hidden="true" />New keys
          </button>
        )}
      </p>
    </div>
  );
}

/* ---------- Helm: values.yaml ---------- */

/** The values to install the ToolJet Helm chart with: its required keys, your address and database, and Redis. */
export function HelmBuilder() {
  const [db, setDb] = useState('chart');
  const [address, setAddress] = useState('https://tooljet.example.com');
  const [pg, setPg] = useState({ host: '', port: '5432', user: '', pass: '', app: 'tooljet_production', tj: 'tooljet_db' });
  const [ssl, setSsl] = useState(false);
  const [redis, setRedis] = useState(true);
  const [chartPass, setChartPass] = useState('');
  const [redisPass, setRedisPass] = useState('');
  const [keys, setKeys] = useState({ lockbox: '', secret: '', jwt: '' });
  const fresh = () => setKeys({ lockbox: hex(32), secret: hex(64), jwt: hex(32) });
  useEffect(fresh, []);
  const set = (key) => (e) => setPg({ ...pg, [key]: e.target.value });

  let origin = address.trim();
  let addressBad = false;
  try {
    const u = new URL(address.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('protocol');
    origin = u.origin;
  } catch (e) {
    addressBad = true;
  }

  const external = db === 'external';
  const host = pg.host.trim() || '<postgresql-host>';
  const user = pg.user.trim() || '<username>';
  const pass = pg.pass || '<password>';
  const port = /^\d{1,5}$/.test(pg.port.trim()) ? pg.port.trim() : '5432';
  const app = pg.app.trim() || 'tooljet_production';
  const tj = pg.tj.trim() || 'tooljet_db';
  const sameDb = external && app === tj;
  const uri = external
    ? `postgres://${pg.user.trim() ? encodeURIComponent(pg.user.trim()) : user}:${pg.pass ? encodeURIComponent(pg.pass) : pass}@${host}:${port}/${tj}`
    : `postgres://postgres:${chartPass ? encodeURIComponent(chartPass) : DB_PASS}@tooljet-postgresql:5432/tooljet_db`;

  const values = [
    'apps:',
    '  tooljet:',
    '    secret:',
    '      data:',
    `        lockbox_key: ${q(keys.lockbox)}`,
    `        secret_key_base: ${q(keys.secret)}`,
    '',
    'env:',
    `  TOOLJET_HOST: ${q(origin)}`,
    `  PGRST_JWT_SECRET: ${q(keys.jwt)}`,
    ...(external ? [] : [`  TOOLJET_DB_PASS: ${q(chartPass || DB_PASS)}`, `  PGRST_DB_URI: ${q(uri)}`]),
    ...(external && ssl ? ['  PGSSLMODE: "require"'] : []),
    '',
    ...(external ? [
      'postgresql:',
      '  enabled: false',
      '',
      'external_postgresql:',
      '  enabled: true',
      `  PG_HOST: ${q(host)}`,
      `  PG_PORT: ${q(port)}`,
      `  PG_USER: ${q(user)}`,
      `  PG_PASS: ${q(pass)}`,
      `  PG_DB: ${q(app)}`,
      '',
      'tooljetdb_external_postgresql:',
      '  enabled: true',
      `  TOOLJET_DB_HOST: ${q(host)}`,
      `  TOOLJET_DB_USER: ${q(user)}`,
      `  TOOLJET_DB_PASS: ${q(pass)}`,
      `  TOOLJET_DB: ${q(tj)}`,
      `  PGRST_DB_URI: ${q(uri)}`,
    ] : [
      'postgresql:',
      '  auth:',
      `    postgresPassword: ${q(chartPass || DB_PASS)}`,
    ]),
    ...(redis ? [
      '',
      '# One Redis for the ToolJet and worker pods to share',
      'redis:',
      '  enabled: true',
      '  auth:',
      `    password: ${q(redisPass || REDIS_PASS)}`,
      '  master:',
      '    persistence:',
      '      enabled: true',
      '    extraFlags:',
      '      - --maxmemory-policy noeviction',
    ] : []),
  ].join('\n');

  return (
    <div className="dp-build pm-build">
      <div className="dp-choice">
        <span className="dp-choice__label" id="pm-helm-db-label">Database</span>
        <span className="dp-choice__options" role="radiogroup" aria-labelledby="pm-helm-db-label">
          {[['chart', 'PostgreSQL in the chart'], ['external', 'Your own PostgreSQL']].map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={db === id} onClick={() => setDb(id)}>{label}</button>
          ))}
        </span>
      </div>
      <div className="pm-form">
        <Field label="Where your users will open ToolJet" span={6} hint={addressBad ? 'Start with http:// or https://' : undefined} bad={addressBad}>
          <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="https://tooljet.example.com" spellCheck={false} data-bad={addressBad || undefined} />
        </Field>
        {!external && (
          <Field label="Database password" span={redis ? 3 : 6} hint="For the chart’s PostgreSQL">
            <input value={chartPass} onChange={(e) => setChartPass(e.target.value)} type="password" autoComplete="new-password" placeholder="Your preferred password" />
          </Field>
        )}
        {external && (
          <>
            <Field label="PostgreSQL host" span={4}><input value={pg.host} onChange={set('host')} placeholder="postgres.example.com" spellCheck={false} /></Field>
            <Field label="Port" span={2}><input value={pg.port} onChange={set('port')} inputMode="numeric" /></Field>
            <Field label="Username" span={3}><input value={pg.user} onChange={set('user')} autoComplete="off" spellCheck={false} /></Field>
            <Field label="Password" span={3}><input value={pg.pass} onChange={set('pass')} type="password" autoComplete="new-password" /></Field>
            <Field label="App database" span={3}><input value={pg.app} onChange={set('app')} spellCheck={false} /></Field>
            <Field label="ToolJet Database" span={3} hint={sameDb ? 'Use a different name' : undefined} bad={sameDb}>
              <input value={pg.tj} onChange={set('tj')} spellCheck={false} data-bad={sameDb || undefined} />
            </Field>
          </>
        )}
        {redis && (
          <Field label="Redis password" span={external ? 6 : 3} hint="For the chart’s Redis">
            <input value={redisPass} onChange={(e) => setRedisPass(e.target.value)} type="password" autoComplete="new-password" placeholder="Your preferred password" />
          </Field>
        )}
      </div>
      <div className="pm-opts">
        <label className="pm-check">
          <input type="checkbox" checked={redis} onChange={(e) => setRedis(e.target.checked)} />
          <span>Turn on the chart’s Redis, shared by the ToolJet and worker pods</span>
        </label>
        {external && (
          <label className="pm-check">
            <input type="checkbox" checked={ssl} onChange={(e) => setSsl(e.target.checked)} />
            <span>Connect over SSL</span>
          </label>
        )}
      </div>
      <Output label="values.yaml" text={values} lang="yaml" />
      <p className="pm-note">
        <span>The keys are generated in your browser and never leave it. Keep <code>values.yaml</code> safe: every upgrade needs the same <code>lockbox_key</code>.{((!external && !chartPass) || (redis && !redisPass)) && <> Type your passwords above, or replace the placeholders.</>}</span>
        <button type="button" className="pm-note__new" onClick={fresh}>
          <RefreshCw size={13} aria-hidden="true" />New keys
        </button>
      </p>
    </div>
  );
}

/* ======================================================================
   Workflows and background jobs
   ====================================================================== */

const SHARED_REDIS = {
  docker: <>Add a <code>redis</code> service to the Compose file, with persistence on and <code>maxmemory-policy</code> set to <code>noeviction</code>.</>,
  ecs: <>Create an Amazon ElastiCache for Redis cluster in the same VPC as the tasks. In its parameter group, set <code>maxmemory-policy</code> to <code>noeviction</code>.</>,
  'google-cloud-run': <>Create a Memorystore for Redis instance in the VPC network the service reaches, with <code>maxmemory-policy</code> set to <code>noeviction</code>.</>,
  'azure-container': <>Create a managed Redis in the same virtual network as the app, with <code>maxmemory-policy</code> set to <code>noeviction</code>.</>,
};

const WORKER_HOW = {
  docker: <>Add a <code>tooljet-worker</code> service that runs the same image with <code>WORKER=true</code>, and turn <code>WORKER</code> off on the <code>tooljet</code> service.</>,
  ecs: <>Create a second task definition with <code>WORKER=true</code>, and run it as its own ECS service, with no load balancer. Set <code>WORKER=false</code> in the web task definition.</>,
  'google-cloud-run': <>Deploy a second Cloud Run service from the same image, with <code>WORKER=true</code>, CPU always allocated and at least one instance. Set <code>WORKER=false</code> on the web service.</>,
  'azure-container': <>Create a second container app from the same image, with <code>WORKER=true</code>, no ingress and at least one replica. Set <code>WORKER=false</code> on the web app.</>,
};

SHARED_REDIS.kube = <>Run Redis in the cluster with <code>redis.yaml</code>, or use a managed Redis, such as ElastiCache, Memorystore or Azure Managed Redis, with <code>maxmemory-policy</code> set to <code>noeviction</code>.</>;
WORKER_HOW.kube = <>Apply <code>tooljet-worker.yaml</code>, a second Deployment that runs the same image with <code>WORKER=true</code>, and set <code>WORKER</code> to <code>false</code> on the <code>tooljet</code> Deployment.</>;

const KUBE_REDIS = [
  'apiVersion: v1',
  'kind: Service',
  'metadata:',
  '  name: redis',
  'spec:',
  '  selector:',
  '    app: redis',
  '  ports:',
  '    - port: 6379',
  '---',
  'apiVersion: apps/v1',
  'kind: StatefulSet',
  'metadata:',
  '  name: redis',
  'spec:',
  '  serviceName: redis',
  '  replicas: 1',
  '  selector:',
  '    matchLabels:',
  '      app: redis',
  '  template:',
  '    metadata:',
  '      labels:',
  '        app: redis',
  '    spec:',
  '      containers:',
  '        - name: redis',
  '          image: redis:7',
  '          args: ["--appendonly", "yes", "--maxmemory-policy", "noeviction", "--requirepass", "$(REDIS_PASSWORD)"]',
  '          env:',
  '            - name: REDIS_PASSWORD',
  '              valueFrom:',
  '                secretKeyRef:',
  '                  name: tooljet-server',
  '                  key: REDIS_PASSWORD',
  '          ports:',
  '            - containerPort: 6379',
  '          volumeMounts:',
  '            - name: data',
  '              mountPath: /data',
  '  volumeClaimTemplates:',
  '    - metadata:',
  '        name: data',
  '      spec:',
  '        accessModes: ["ReadWriteOnce"]',
  '        resources:',
  '          requests:',
  '            storage: 1Gi',
].join('\n');

const KUBE_WORKER = [
  'apiVersion: apps/v1',
  'kind: Deployment',
  'metadata:',
  '  name: tooljet-worker',
  'spec:',
  '  replicas: 1',
  '  selector:',
  '    matchLabels:',
  '      app: tooljet-worker',
  '  template:',
  '    metadata:',
  '      labels:',
  '        app: tooljet-worker',
  '    spec:',
  '      containers:',
  ...container('tooljet-worker'),
  '          env:',
  '            - name: WORKER',
  '              value: "true"',
  '            - name: TOOLJET_WORKFLOW_CONCURRENCY',
  '              value: "5"',
  ...resources,
].join('\n');

const WORKER_COMPOSE = [
  'services:',
  '  tooljet:',
  '    # ...the tooljet service from above, with these changes:',
  '    environment:',
  '      PORT: "80"',
  '      WORKER: "false"',
  '    depends_on:',
  '      - postgres',
  '      - redis',
  '',
  '  tooljet-worker:',
  `    image: ${IMAGE}`,
  '    platform: linux/amd64',
  '    restart: always',
  '    env_file: .env',
  '    environment:',
  '      WORKER: "true"',
  '      TOOLJET_WORKFLOW_CONCURRENCY: "5"',
  '    command: npm run start:prod',
  '    depends_on:',
  '      - postgres',
  '      - redis',
  '',
  '  redis:',
  '    image: redis:7',
  '    restart: always',
  '    command: redis-server --appendonly yes --maxmemory-policy noeviction',
  '    volumes:',
  '      - ./redis_data:/data',
].join('\n');

/** One container that does everything, or separate workers that share one Redis. */
export function Workers({ platform, alone }) {
  const [tab, setTab] = useState('one');
  const docker = platform === 'docker';
  const kube = KUBE.includes(platform);
  return (
    <div className="pm-workers">
      <div className="dp-ai__tabs pm-workers__tabs" role="tablist" aria-label="How to run workflows">
        {[['one', 'In the ToolJet container'], ['separate', 'In separate workers']].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab === 'one' ? (
        <div className="pm-workers__body" role="tabpanel">
          <p>The simplest setup. The ToolJet {kube ? 'pod' : 'container'} runs workflow jobs itself, with the Redis built into its image, so there’s nothing else to run. {alone ? <>Set <code>WORKER=true</code> on it</> : <>The setup above already adds <code>WORKER=true</code></>}; to run more jobs at once, raise <code>TOOLJET_WORKFLOW_CONCURRENCY</code>.</p>
          <Output label="Environment variables" text={'WORKER=true\nTOOLJET_WORKFLOW_CONCURRENCY=5'} />
        </div>
      ) : (
        <div className="pm-workers__body" role="tabpanel">
          <ol className="dp-steps pm-workers__steps">
            <li><b><span>1</span>Add a shared Redis</b><small>{SHARED_REDIS[kube ? 'kube' : platform]}</small></li>
            <li><b><span>2</span>Connect every {kube ? 'pod' : 'container'}</b><small>Point ToolJet and every worker at that Redis with <code>REDIS_HOST</code> and <code>REDIS_PORT</code>.</small></li>
            <li><b><span>3</span>Add workers</b><small>{WORKER_HOW[kube ? 'kube' : platform]}</small></li>
          </ol>
          {kube ? (
            <>
              <Files files={[{ name: 'redis.yaml', text: KUBE_REDIS }, { name: 'tooljet-worker.yaml', text: KUBE_WORKER }]} />
              <div className="pm-stack-out">
                <Output label="Add to stringData in tooljet-secret.yaml" text={`  REDIS_HOST: "redis"\n  REDIS_PORT: "6379"\n  REDIS_PASSWORD: ${q(REDIS_PASS)}   # a password you choose`} lang="yaml" />
                <Output label="Add to the tooljet container in tooljet.yaml" text={'          env:\n            - name: WORKER\n              value: "false"'} lang="yaml" />
              </div>
            </>
          ) : docker ? (
            <>
              <Output label="Add to docker-compose.yaml" text={WORKER_COMPOSE} lang="yaml" />
              <Output label="Add to .env" text={'REDIS_HOST=redis\nREDIS_PORT=6379'} />
            </>
          ) : (
            <>
              <Output label="Every container" text={'REDIS_HOST=<redis-host>\nREDIS_PORT=6379\n\n# If your Redis needs them:\nREDIS_PASSWORD=<password>\nREDIS_TLS=true\n# A Redis ACL user: set both to the same name\nREDIS_USERNAME=<username>\nREDIS_USER=<username>'} />
              <div className="pm-two">
                <Output label="The ToolJet container" text="WORKER=false" />
                <Output label="Each worker" text={'WORKER=true\nTOOLJET_WORKFLOW_CONCURRENCY=5'} />
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/* ======================================================================
   Small pieces
   ====================================================================== */

/** Numbered steps as cards joined by a moving line, such as the steps of an upgrade. */
export function Steps({ items }) {
  return (
    <ol className="dp-steps pm-steps">
      {items.map(([title, text], i) => (
        <li key={title}><b><span>{i + 1}</span>{title}</b><small>{text}</small></li>
      ))}
    </ol>
  );
}

const RULES = [
  ['22', 'SSH', 'Your IP address only', 'So you can sign in to the server.'],
  ['80', 'HTTP', 'Anywhere', 'So people can reach ToolJet.'],
  ['443', 'HTTPS', 'Anywhere', 'So people can reach ToolJet over HTTPS.'],
];

/** The inbound ports to open. */
export function PortRules() {
  return (
    <div className="pm-ports">
      {RULES.map(([port, name, from, why]) => (
        <div key={port} className="pm-port" data-private={port === '22' || undefined}>
          <span className="pm-port__head"><b>{port}</b><small>TCP · {name}</small></span>
          <span className="pm-port__from">{from}</span>
          <p>{why}</p>
        </div>
      ))}
    </div>
  );
}
