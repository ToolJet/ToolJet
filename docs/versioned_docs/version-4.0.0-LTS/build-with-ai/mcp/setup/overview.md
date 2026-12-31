---
id: overview
title: Setup
sidebar_label: Overview
slug: /build-with-ai/mcp/setup
---

ToolJet MCP connects your coding agent to your ToolJet workspace, so it can build and change apps in the instance you already use, whether that's ToolJet Cloud or your own self-hosted domain.

Setting up has two parts: choose how your client authenticates with ToolJet, then follow the guide for your client. Each client guide covers both methods.

:::tip React Builder apps
To work on a React Builder app from a local code editor or coding agent, see [Build Locally](../../../app-builder/react-builder/local-development.md).
:::

## Choose an Authentication Method

ToolJet MCP supports two ways to connect. With either one, the agent works in a single workspace and can't go beyond your own permissions in it.

| | OAuth | Personal access token (PAT) |
|:--|:--|:--|
| **Available on** | ToolJet Cloud, and self-hosted instances where a super admin has turned on [Hosted MCP](#turning-on-oauth-for-a-self-hosted-instance) | ToolJet Cloud and self-hosted |
| **How you authenticate** | Sign in to your workspace in the browser, with password or SSO, and approve access | Create a token in **Workspace settings** and give it to your client |
| **Where the MCP server runs** | Hosted by ToolJet, so there's nothing to install or run locally | On your machine, which needs Node.js 20 or newer |
| **App-builder skill** | Installed separately, as the `tooljet-app-builder-skills` plugin | Included in the `tooljet-app-builder` plugin |
| **How long access lasts** | 30 days, or until the client goes unused for 7 days. Then you reconnect from your client | Until the token's expiry date, or until you revoke it |
| **Where you revoke access** | **Profile settings > Connected AI clients** | **Workspace settings > Personal access token** |

**Which one should you use?**

- **Where OAuth is available**, use it if your client supports it. There's no token to create or store and no local server to run.
- **On a self-hosted instance without Hosted MCP**, use a personal access token.
- **For Microsoft 365 Copilot**, use a personal access token. Its setup uses a token everywhere.

Personal access tokens are created by workspace admins, super admins and users who've been given permission to create them. End users can't create one.

## Select Your AI Client

Each guide walks you through both methods your client supports.

| Client | OAuth (Cloud) | Personal access token | Guide |
|:-------|:-------------:|:---------------------:|:------|
| Claude Code | Yes | Yes | [Set up ToolJet MCP in Claude Code](/docs/build-with-ai/mcp/setup/claude-code) |
| Codex | Yes | Yes | [Set up ToolJet MCP in Codex](/docs/build-with-ai/mcp/setup/codex) |
| Cursor, Cline, and other MCP clients | Yes, if the client supports remote MCP servers with OAuth | Yes | [Set up ToolJet MCP in other MCP clients](/docs/build-with-ai/mcp/setup/other-clients) |
| Grok Build | No | Yes | Follow the **Grok Build** tab in **Build ToolJet apps from your coding agent** in ToolJet |
| Microsoft 365 Copilot | No | Yes | [Set up ToolJet MCP in Microsoft 365 Copilot](/docs/build-with-ai/mcp/setup/microsoft-copilot) |

## OAuth Connections

:::info Where OAuth is available
OAuth connections are available on ToolJet Cloud, and on self-hosted instances where a super admin has turned on Hosted MCP.
:::

### Turning On OAuth for a Self-Hosted Instance

<PlanBadge type="enterprise" />

On a self-hosted instance, a super admin turns on OAuth for everyone:

1. Go to **Settings > Manage instance settings**.
2. Turn on **Hosted MCP**. The instance connects to ToolJet's hosted MCP service, and a **Team MCP URL** appears.

Each user then copies the **Team MCP URL** from **Profile settings > Connected AI clients** and adds it to their MCP client, in place of the workspace URL used on ToolJet Cloud. The client and the browser must be able to reach your ToolJet instance, for example over your VPN. Sign-in, consent and revocation all happen on your instance. Turning **Hosted MCP** off disconnects every client that connected this way.

With Hosted MCP, requests from AI clients pass through ToolJet's hosted MCP service on their way to your instance, which checks each one against the user's current access before running it. Your instance must be able to make outbound HTTPS connections to that service.

### What You Approve

When your client connects with OAuth, ToolJet opens a consent screen in your browser. It shows the client's name, the account you're signed in with, the workspace, and the permissions the client is requesting:

| Permission | What it allows |
|:-----------|:---------------|
| **Apps** | Create and manage apps and their components. |
| **Data sources & database** | Access data sources, run queries, and manage ToolJet Database. |
| **Workflows** | Create, manage, and run workflows. |
| **Users & access control** | Manage workspace users and custom groups. |

The client can make changes only within your existing workspace permissions. Approving a permission doesn't give a viewer edit rights or a builder admin rights.

The callback address appears under the **Allow access** and **Cancel** buttons. ToolJet doesn't verify the client's name, so continue only if you started the connection and recognize the address.

A connection is bound to the workspace you approved it in. To use the agent in another workspace, connect again with that workspace's server URL.

### Manage Connected Clients

To see the clients you've authorized in the current workspace, go to **Profile settings > Connected AI clients**. Each entry lists the client's name and the scopes it was granted, such as `apps` and `data`. Click **Disconnect** to revoke a client's access. The change applies to the client's next request.

<!-- TODO screenshot: the Connected AI clients card in Profile settings with one or two connected clients and their Disconnect buttons -->

A connection expires after 30 days, or sooner if the client goes unused for 7 days. To keep working, reconnect from your client and approve access again. ToolJet also disconnects clients automatically when:

- Your password changes, or an administrator ends your sessions.
- You're removed from or disabled in the workspace, or the workspace is archived.
- The workspace's login or SSO settings change.
- On a self-hosted instance, a super admin turns off **Hosted MCP**.

Signing out of ToolJet in your browser doesn't disconnect your AI clients.
