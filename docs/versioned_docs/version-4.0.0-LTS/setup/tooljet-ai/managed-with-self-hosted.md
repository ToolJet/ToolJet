---
id: managed-with-self-hosted
title: Setup ToolJet Managed AI Server with ToolJet Self Hosted
sidebar_label: ToolJet AI Server on Self Hosted
---

import { AiRoute, AiDomains, Steps } from '@site/src/components/DeployOverview';

<PlanBadge type="self-hosted" />

Your self-hosted ToolJet can use the same AI server that powers ToolJet Cloud, so you don't have to deploy one of your own. AI requests go over HTTPS to the ToolJet Managed AI Server, which calls the LLM provider with ToolJet's own key, and the usage comes out of your instance's AI credits. All your instance needs is outbound access to a few ToolJet domains.

<AiRoute setup="managed" />

To see how this compares with the other setups, read [Setup ToolJet AI](/docs/setup/tooljet-ai/overview).

## Before You Begin {#prerequisites}

- **A ToolJet license with AI turned on**, and AI credits to spend.
- **Outbound HTTPS (port 443)** from your ToolJet server to the ToolJet AI domains below.

## Set It Up {#setup}

<Steps items={[
  ['Check your credits', 'Make sure your license includes AI credits. To buy more, see Buy Add-on Credits.'],
  ['Allow the domains', 'Let your ToolJet server reach the ToolJet AI domains over HTTPS, through your firewall, proxy or egress rules.'],
  ['Use ToolJet AI', 'AI features turn on in your workspaces by themselves, billed to your instance’s AI credits.'],
]} />

To buy credits, follow the **Self-Hosted Deployment** steps under [Buy Add-on Credits](/docs/build-with-ai/ai-credits#buy-add-on-credits). If your instance can't be reached from the internet, also read [Closed or Private Networks](#closed-or-private-networks).

## Whitelisting Network Access {#whitelisting-network-access}

If your instance runs behind a firewall, a proxy or a restricted egress policy, allow outbound HTTPS to these domains:

<AiDomains />

If your instance uses an [HTTP proxy](/docs/setup/http-proxy), make sure these domains are reachable through it.

## Closed or Private Networks {#closed-or-private-networks}

To build an app, the ToolJet Managed AI Server uses an MCP server that creates and changes pages, components and queries by calling ToolJet's API. If nobody can reach your instance from the internet, for example because it runs on a private network or behind a firewall that blocks inbound traffic, the AI server can't call your instance directly.

The **MCP socket relay** solves this. ToolJet runs the MCP server inside its own container, and the AI server sends its requests over the outbound connection your instance has already opened. The MCP server then applies them by calling ToolJet locally. Your instance needs no inbound access, and the session the MCP server uses stays on your host.

- **From v4.0.15**, the relay is on by default in the official `tooljet/tooljet` image. You don't need to set anything.
- **On earlier v4 versions**, turn it on by setting this variable on your ToolJet server, then restart it:

  ```bash
  ENABLE_MCP_SOCKET_RELAY=true
  ```

To turn the relay off, set `ENABLE_MCP_SOCKET_RELAY=false`.

If ToolJet logs `MCP socket relay is enabled but no bundle at /app/mcp/index.js; staying off.`, your image doesn't include the MCP server, so the relay stays off. Use the official `tooljet/tooljet` image, which includes it.

### Point the MCP Server at ToolJet Inside the Container {#point-the-mcp-server-at-tooljet-inside-the-container}

The MCP server calls ToolJet inside the container, over the loopback address, at the port ToolJet listens on (`PORT`, which is `3000` unless you set it), followed by your [`SUB_PATH`](/docs/setup/tooljet-subpath), if you set one. So it works even when your public `TOOLJET_HOST` address can't be reached from inside the container. You don't need to configure anything.

To send these calls somewhere else, for example back through your proxy at your public address, set `TOOLJET_MCP_API_URL`:

```bash
TOOLJET_MCP_API_URL=https://tooljet.example.com/tooljet
```

## Billing {#billing}

For self-hosted deployments, AI credits are pooled at the **instance level**, so every workspace on the instance draws from the same balance. See [Credit Allocation](/docs/build-with-ai/ai-credits#credit-allocation).

## Switching the AI Provider {#switching-the-ai-provider}

With this setup, each person picks the LLM provider and model for their own AI chats. See [Selecting an AI Model](/docs/build-with-ai/model-selection).

## Switching to a Different Setup {#switching-to-a-different-setup}

- To use your own LLM API key, while requests still go through the ToolJet Managed AI Server, see [Bring Your Own Key (BYOK)](/docs/setup/tooljet-ai/bring-your-own-key).
- To keep every AI request inside your own infrastructure, with nothing sent to the ToolJet Managed AI Server, see [ToolJet AI Enterprise](/docs/setup/tooljet-ai/tj-ai-enterprise).
