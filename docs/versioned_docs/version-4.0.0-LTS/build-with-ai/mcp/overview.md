---
id: overview
title: Overview
---

import { Anchors } from '@site/src/components/EnvVars';

ToolJet MCP lets the coding agent you already use, such as Claude Code or Codex, build and change apps in your ToolJet workspace. You describe what you want in your editor or terminal, and the agent creates the app, its queries and its data in ToolJet. The result is an ordinary ToolJet app that you can keep refining in the App Builder.

It's built on the [Model Context Protocol](https://modelcontextprotocol.io/introduction) (MCP), an open standard for connecting AI agents to other software. The ToolJet MCP server gives your agent ToolJet's own tools, together with a skill that teaches it how ToolJet apps are put together. To connect your agent, follow the [Setup](/docs/build-with-ai/mcp/setup) guide.

## What You Can Do

<CardGrid min={240}>
  <FeatureCard icon="sparkles" title="Build Apps" description="Create an app from a prompt, with its pages, queries and components built and connected for you." />
  <FeatureCard icon="code" title="Change Apps" description="Change any app, whether you built it by hand, with ToolJet AI or with your agent. Components and queries are edited in place." />
  <FeatureCard icon="database" title="Work With Data" description="Inspect your data sources, create ToolJet Database tables, add rows, and write queries against any connected data source." />
  <FeatureCard icon="workflow" title="Build Workflows" description="Create and run workflows, and manage their schedules, approvals and webhooks." />
  <FeatureCard icon="lock" title="Manage Access" description="Invite users, assign them to groups, and set who can open each page or run each query." />
  <FeatureCard icon="message-question" title="Use Plain Language" description="Describe the outcome you want. Your agent picks the right tools by itself, so you never name them." />
</CardGrid>

<Anchors ids="benefits-of-using-tooljet-mcp" />

## Why Build Through MCP

- **No ToolJet AI credits.** The work runs on your coding agent's own model subscription.
- **Better results.** Agents build against ToolJet's real schemas and contracts instead of guessing how ToolJet works inside.
- **Your workflow.** Create and change apps from the editor you already use, without switching to ToolJet.
- **Checked work.** Agents can run their own queries to confirm the data is right, and agents with browser access can open the app they built and check that it works.
- **Extensible.** Combine ToolJet MCP with other skills and MCP servers, for example to read a Figma design before building from it.

<Anchors ids="supported-mcp-clients" />

## Supported Clients

ToolJet MCP works with any MCP-compatible client. These have their own setup in ToolJet's **Build ToolJet apps from your coding agent** dialog:

<CardGrid columns={2}>
  <FeatureCard icon={<img className="mcp-logo" src="/img/tooljet-ai/mcp/claude-code.svg" alt="" />} title="Claude Code" description="Anthropic's coding agent, with a packaged plugin." href="/docs/build-with-ai/mcp/setup/claude-code" />
  <FeatureCard icon={<img className="mcp-logo mcp-logo--dark-art" src="/img/tooljet-ai/mcp/codex.svg" alt="" />} title="Codex" description="OpenAI's coding agent, with a packaged plugin." href="/docs/build-with-ai/mcp/setup/codex" />
  <FeatureCard icon={<img className="mcp-logo mcp-logo--light-art" src="/img/tooljet-ai/mcp/grok-build.svg" alt="" />} title="Grok Build" description="xAI's coding agent, set up from the dialog in ToolJet." href="/docs/build-with-ai/mcp/setup" />
  <FeatureCard icon="plug" title="Others" description="Cursor, Cline or any other MCP client." href="/docs/build-with-ai/mcp/setup/other-clients" />
</CardGrid>

Microsoft 365 Copilot agents can connect too. See [Microsoft 365 Copilot](/docs/build-with-ai/mcp/setup/microsoft-copilot).

<Anchors ids="tooljet-mcp-auditability" />

## Who the Agent Acts As

Your agent always works as you. A personal access token belongs to the ToolJet user who created it and works in a single workspace, with that user's permissions. An [OAuth connection](/docs/build-with-ai/mcp/setup#choose-an-authentication-method), available on ToolJet Cloud and on self-hosted instances with Hosted MCP turned on, is approved by a signed-in user for one workspace and works the same way, within the permissions approved on the consent screen.

So the agent can't reach other workspaces, or anything its user couldn't reach, and the changes it makes are recorded as that user's. ToolJet's audit logs record the acting user, the action, the time and the app, query, user, group or permission involved, so you can trace what an agent changed.

## Requirements

- An MCP-compatible coding agent.
- A ToolJet personal access token for the workspace you want to build in, or an OAuth connection where it's available.
- Node.js 20 or newer, available to your agent, when you run the server on your machine with a token.

## Related

<CardGrid min={220}>
  <NextStepCard title="Setup" description="Choose how to connect, then follow the guide for your client." href="/docs/build-with-ai/mcp/setup" />
  <NextStepCard title="App Generation" description="Build and change apps from your agent." href="/docs/build-with-ai/mcp/app-generation" />
  <NextStepCard title="Supported Tools" description="Everything your agent can do once it's connected." href="/docs/build-with-ai/mcp/supported-tools" />
  <NextStepCard title="Security" description="What the agent can reach, and how to limit it." href="/docs/build-with-ai/mcp/security" />
</CardGrid>
