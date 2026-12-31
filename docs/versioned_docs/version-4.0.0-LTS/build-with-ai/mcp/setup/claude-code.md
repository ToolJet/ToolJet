---
id: claude-code
title: Claude Code
---

import { Anchors } from '@site/src/components/EnvVars';

Connect ToolJet MCP to Claude Code so your agent can build and modify applications in your ToolJet workspace, whether that's ToolJet Cloud or your own self-hosted domain.

You can connect with OAuth, on ToolJet Cloud and on self-hosted instances with Hosted MCP turned on, or with a personal access token. To compare the two, see [Choose an Authentication Method](/docs/build-with-ai/mcp/setup#choose-an-authentication-method).

## Prerequisites

- Claude Code installed.
- For the personal access token method: Node.js 20 or newer, available to Claude Code.
- Access to the ToolJet workspace you want the agent to build in.

## Connect with OAuth

:::info Where OAuth is available
OAuth is available on ToolJet Cloud, and on self-hosted instances where a super admin has turned on [Hosted MCP](/docs/build-with-ai/mcp/setup#turning-on-oauth-for-a-self-hosted-instance). Otherwise, [connect with a personal access token](#connect-with-a-personal-access-token).
:::

**Claude Code > ToolJet's hosted MCP server > ToolJet workspace**

Claude Code connects to the MCP server that ToolJet hosts, and you authorize it by signing in to your workspace in the browser. There's no token to create and no server to run on your machine.

### Step 1: Copy the Server Command

1. In ToolJet, open the workspace you want the agent to build in.
2. Open the **Build ToolJet apps from your coding agent** dialog, from the coding-agent cards on the Home page or the **Connect** button in the AI chat.
3. Under **Connect your agent**, select **OAuth**, then select **Claude Code**.
4. Copy the command. On ToolJet Cloud, the server URL in it ends with your workspace ID, so each workspace has its own URL. On a self-hosted instance, you can also copy the **Team MCP URL** from **Profile settings > Connected AI clients**.

### Step 2: Add the Server

Run the command in your terminal. It looks like this, with your workspace's URL in place of `<workspace-mcp-url>`:

```bash
claude mcp add --transport http tooljet-oauth '<workspace-mcp-url>'
```

### Step 3: Sign In and Approve Access

1. Open Claude Code in the same directory, run `/mcp`, select **tooljet-oauth**, and authenticate. Claude Code opens ToolJet in your browser.
2. Sign in to the workspace with any method it allows, such as password or SSO. If you're already signed in, ToolJet skips this step.
3. Review the permissions the client is requesting, and check the callback address shown under the buttons. For what each permission allows, see [What You Approve](/docs/build-with-ai/mcp/setup#what-you-approve).
4. Click **Allow access**. Your browser returns you to Claude Code.

### Step 4: Install the App-Builder Skill

The OAuth connection gives your agent ToolJet's tools. To also give it the `tooljet-app-builder` skill, which teaches the agent ToolJet's app model and build recipe, install the skill-only plugin:

```
/plugin marketplace add ToolJet/tooljet-mcp
/plugin install tooljet-app-builder-skills@tooljet
```

Install `tooljet-app-builder-skills`, not the `tooljet-app-builder` plugin used with a personal access token. That plugin also registers a local server, and using both loads the same guidance twice. Restart Claude Code after installing.

### Step 5: Verify the Connection

Ask your agent whether it can reach ToolJet:

> Can you connect to ToolJet?

The agent should confirm the connection and name your workspace. To see or revoke the connection later, go to **Profile settings > Connected AI clients** in ToolJet.

## Connect with a Personal Access Token

### How It Works

**Claude Code > ToolJet MCP server > ToolJet workspace**

The `tooljet-app-builder` plugin runs the ToolJet MCP server on your machine and installs the `tooljet-app-builder` skill, which teaches the agent ToolJet's app model and build recipe. When you install it, Claude Code asks for your ToolJet URL and personal access token, and keeps the token in its secure credential store.

A token only works in the workspace it was created in, and every tool call runs with the permissions of the token's owner. The token you choose decides what the agent can see and change.

### Step 1: Create a Personal Access Token

1. In ToolJet, open the workspace you want the agent to build in.
2. Go to **Workspace settings > Personal access token** and click **Create new token**. Enter a **Token name**, pick an **Expiration** date, and click **Create token**.
3. Copy the token, which begins with `tj_pat_`. ToolJet shows it only once.

<img className="screenshot-full img-full" src="/img/tooljet-ai/mcp/pat-v2.png" alt="Personal access tokens in Workspace settings, with the Create new token button and a list of tokens" />

<Anchors ids="step-3-install-the-plugin install-through-the-marketplace install-directly-from-the-repository" />

### Step 2: Install the Plugin

In Claude Code, run these two commands in order. The first adds ToolJet's repository as a plugin marketplace, and the second installs the plugin from it:

```
/plugin marketplace add ToolJet/tooljet-mcp
/plugin install tooljet-app-builder@tooljet
```

Because the marketplace stays registered, you can get newer versions later with `/plugin marketplace update tooljet`.

<Anchors ids="step-2-set-your-environment-variables option-1-your-shell-profile option-2-claude-code-settings-file all-projects a-single-project verify-before-you-continue" />

### Step 3: Enter Your ToolJet Details

Claude Code opens the plugin's configuration dialog. Fill in:

| Field | What to enter |
| ----- | ------------- |
| **ToolJet deployment URL** | The address where you open ToolJet, for example `https://tooljet.example.com`. Use `https://` for anything other than a local instance. |
| **ToolJet API URL (optional)** | Leave it blank when ToolJet's API and UI share one address, which is the usual case. Set it only when your API runs on a separate origin. |
| **ToolJet personal access token** | The token from Step 1. |

Enter the token only in this masked field, never in a chat with your agent. The token is sent only to your ToolJet instance.

To change these values later, run `/plugin configure tooljet-app-builder@tooljet`, then restart Claude Code. The plugin doesn't read `TOOLJET_PAT` or other environment variables, so values set in your shell profile have no effect on it.

:::note
The Claude Code tab in ToolJet's **Build ToolJet apps from your coding agent** dialog still shows environment variables to export. With the current plugin, enter the same values in the configuration dialog instead.
:::

<!-- TODO verify: whether the dialog's Claude Code tab has been updated to the plugin configuration dialog (still shows export commands in v4.0.20, BuildFromEditorModal.jsx:97) -->

### Step 4: Verify the Connection

Ask your agent whether it can reach ToolJet:

> Can you connect to ToolJet?

The agent should confirm the connection and name the workspace your token belongs to.

Once that works, try a build:

> Build me a tickets dashboard on my ToolJet DB.

The agent should inspect your data sources, create an app, add a query, bind a table to it, and hand back links for editing and testing the finished app.

## Troubleshooting

If something doesn't work, see [Troubleshooting](/docs/build-with-ai/mcp/setup/troubleshooting).

## Related

- [ToolJet MCP Overview](/docs/build-with-ai/mcp/overview)
- [App Generation](/docs/build-with-ai/mcp/app-generation)
- [Supported Tools](/docs/build-with-ai/mcp/supported-tools)
- [Security](/docs/build-with-ai/mcp/security)
