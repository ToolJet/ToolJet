import React from 'react';
import Head from '@docusaurus/Head';
import Demo from '../Quickstart/Demo';
import { EnvScreen, TryScreen } from './screens';

/* The deployment scenes, played by the Quickstart's Demo. See Demo.jsx for what a step can do. */

// The terminal and the editor are set in Geist Mono, as on the Quickstart page.
const FONTS = 'https://fonts.googleapis.com/css2?family=Geist+Mono&display=swap';

/* ---------- 2. Try it ---------- */
const TRY = [
  { say: 'Run one Docker command. The image has ToolJet and its own PostgreSQL database inside.', set: { typed: true }, phone: { x: 34, y: 30, w: 640 }, hold: 3400 },
  { say: 'ToolJet sets up its database and starts.', set: { logs: 1 }, hold: 1800 },
  { say: 'When the log says it started, ToolJet is ready at http://localhost.', set: { logs: 2 }, phone: { x: 34, y: 40, w: 770 }, hold: 2400 },
  { say: 'Open it in your browser, and ToolJet asks you to set up the admin account.', set: { browser: true }, phone: { x: 220, y: 130, w: 600 }, hold: 1800 },
  { set: { filled: true }, hold: 2600 },
  { say: 'Sign up, and your ToolJet is ready for you to start building.', click: 'signup', set: { pressed: true }, hold: 2800 },
];

export function TryScene() {
  return (
    <>
      <Head><link rel="stylesheet" href={FONTS} /></Head>
      <Demo pauseOnHover label="Running ToolJet with Docker and opening it for the first time" steps={TRY} screen={TryScreen} />
    </>
  );
}

/* ---------- 4. Configure ---------- */
// The whole editor first, then the camera moves to each group of variables.
const TOP = { x: 292, y: 0, w: 900 };
const BOTTOM = { x: 292, y: 226, w: 900 };
const CONFIG = [
  { say: 'ToolJet is configured with environment variables. With Docker Compose, they go in a .env file beside docker-compose.yaml.', phone: { x: 292, y: 40, w: 600 }, hold: 2800 },
  { say: 'TOOLJET_HOST is the address your users open ToolJet at.', set: { focus: 'host' }, view: TOP, phone: { x: 292, y: 40, w: 600 }, hold: 2600 },
  { say: 'LOCKBOX_MASTER_KEY encrypts data source credentials, and SECRET_KEY_BASE encrypts session cookies. Generate each with openssl.', set: { focus: 'keys', keys: true }, view: { x: 292, y: 158, w: 988 }, phone: { x: 292, y: 150, w: 610 }, hold: 3800 },
  { say: 'The PG_ variables connect ToolJet to the PostgreSQL database for your applications, users and settings.', set: { focus: 'pg', keys: false }, view: { x: 292, y: 150, w: 900 }, phone: { x: 292, y: 230, w: 560 }, hold: 3000 },
  { say: 'The TOOLJET_DB_ and PostgREST variables set up ToolJet Database.', set: { focus: 'tjdb' }, view: BOTTOM, phone: { x: 292, y: 410, w: 640 }, hold: 3000 },
  { say: 'Add Redis only when you run more than one instance or separate workers.', set: { focus: 'redis' }, view: BOTTOM, phone: { x: 292, y: 500, w: 560 }, hold: 3200 },
];

export function ConfigScene() {
  return (
    <>
      <Head><link rel="stylesheet" href={FONTS} /></Head>
      <Demo pauseOnHover label="The environment variables in a .env file" steps={CONFIG} screen={EnvScreen} />
    </>
  );
}
