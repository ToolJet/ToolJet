---
id: http-proxy
title: Connecting via HTTP proxy
slug: /setup/http-proxy/
description: Send ToolJet's outgoing HTTP and HTTPS requests through your network's proxy.
---

import { ProxyFlow, ProxyBuilder, Links } from '@site/src/components/DeployOverview';

If your network only lets servers reach the internet through an HTTP proxy, you can point ToolJet at it with one environment variable. ToolJet then sends its outgoing HTTP and HTTPS requests, such as REST API queries, through the proxy. Connections that aren't HTTP, such as those to PostgreSQL and Redis, still go straight to their destination.

Select each kind of connection below to see the route it takes.

<ProxyFlow />

## Set up the proxy {#url-format}

Enter your proxy's address to get the lines to add to your environment. The proxy URL starts with `http://`, even though the proxy carries HTTPS requests too, and it can include a username and password, which the builder encodes for you.

<ProxyBuilder />

Then restart ToolJet. As it starts, its logs show `Setting up global HTTP proxy:` followed by the proxy URL. The line shows the URL exactly as you set it, including any username and password, so keep your logs private.

## Reach some hosts directly {#no-proxy}

Once the proxy is set, ToolJet sends its HTTP requests through it whatever the host, including requests to services inside your network, such as PostgREST at the address in `PGRST_HOST`. If your proxy can't reach a host, list it in `GLOBAL_AGENT_NO_PROXY`, and ToolJet reaches it directly. Separate the hosts with commas, use `*` as a wildcard, such as `*.internal.example.com`, and add a port to match only that port, such as `localhost:3000`.

| Variable | Description | Default |
|---|---|---|
| `TOOLJET_HTTP_PROXY` | The proxy's URL, such as `http://proxy.example.com:8080`. ToolJet uses it for both HTTP and HTTPS requests. It must start with `http://`, and the port is `80` if you leave it out. | Unset |
| `GLOBAL_AGENT_NO_PROXY` | Hosts ToolJet reaches directly instead of through the proxy, comma-separated. | Unset |
| `GLOBAL_AGENT_HTTPS_PROXY` | A different proxy for HTTPS requests, if you have one. | The value of `TOOLJET_HTTP_PROXY` |

## How it works {#package-information}

ToolJet uses the [global-agent](https://www.npmjs.com/package/global-agent) package. When `TOOLJET_HTTP_PROXY` is set, ToolJet hands it to global-agent as it starts, and global-agent routes the server's outgoing HTTP and HTTPS requests through the proxy. The `GLOBAL_AGENT_` variables above are read by global-agent itself.

<Links items={[
  ['/docs/setup/env-vars', 'Environment variables', 'Every variable ToolJet reads, and what it does.'],
  ['/docs/setup/tooljet-subpath', 'Deploy on a subpath', 'Serve ToolJet from a path such as /apps/tooljet.'],
]} />
