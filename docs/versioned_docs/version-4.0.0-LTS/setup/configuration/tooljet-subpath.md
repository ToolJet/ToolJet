---
id: tooljet-subpath
title: Deploying ToolJet on a Subpath
slug: /setup/tooljet-subpath/
description: Serve ToolJet from a path on your domain, such as /apps/tooljet/, instead of from the root.
---

import { SubpathBuilder, Links } from '@site/src/components/DeployOverview';

You can serve ToolJet from a path on your domain, such as `https://www.yourcompany.com/apps/tooljet/`, instead of from the root of a domain of its own. That's handy when ToolJet shares a domain with other apps behind the same reverse proxy.

Type the address your users will open ToolJet at to see the environment variables to set, along with an example reverse proxy rule.

<SubpathBuilder />

## The Variables {#environment-variables}

| Variable | Description |
|---|---|
| `TOOLJET_HOST` | The public URL of your domain, without the path, such as `https://www.yourcompany.com`. |
| `SUB_PATH` | The path ToolJet is served at, such as `/apps/tooljet/`. It must start and end with `/`. It applies when the ToolJet server serves the frontend, which it does by default. |

For every other variable, see [Environment Variables](/docs/setup/env-vars).

## Set Up Your Reverse Proxy {#reverse-proxy}

With `SUB_PATH` set, ToolJet serves everything under that path: the app, its API and its WebSocket connections. So forward requests to ToolJet with the path unchanged, and a request for `/apps/tooljet/api/...` reaches ToolJet as `/apps/tooljet/api/...`. In nginx, that's a `proxy_pass` with no path after the address, as in the example above. Pass the WebSocket upgrade headers too, so live features such as multiplayer editing keep working.

Health checks are the one exception: `/api/health` stays at the root of the server, without the subpath, so point your load balancer's health check there.

## Upgrading {#upgrading-to-the-latest-lts-version}

<span id="prerequisites-for-upgrading" />

A subpath doesn't change how you upgrade. Follow the upgrade steps for your deployment method, and back up both of ToolJet's databases first.

<Links items={[
  ['/docs/setup/upgrade-to-lts', 'Upgrade to LTS', 'The upgrade steps for each deployment method.'],
  ['/docs/setup/choose-your-tooljet', 'Deployment version', 'Pick the ToolJet version to deploy.'],
  ['/docs/setup/http-proxy', 'HTTP proxy', 'Send ToolJet’s outbound traffic through a proxy.'],
]} />
