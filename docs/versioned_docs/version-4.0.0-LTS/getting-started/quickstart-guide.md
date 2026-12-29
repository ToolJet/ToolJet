---
id: quickstart-guide
title: Quickstart
description: Generate an application with AI in React Builder or Visual Builder, modify it, and release it.
---

import { AppPreview, BuilderSwitch, BuildDemo, For, OpenDemo, RefineDemo, ReleaseDemo } from '@site/src/components/Quickstart';

ToolJet offers two ways to build applications: React Builder and Visual Builder. This guide covers generating, modifying and releasing a support desk application with either one.

<BuilderSwitch />

<For builder="react">

React Builder applications are written in React and TypeScript, and can be edited in ToolJet or in a local code editor.

<AppPreview />

</For>
<For builder="visual">

Visual Builder applications are assembled from components on a drag-and-drop canvas and connected to data through queries.

<AppPreview visual />

</For>

## 1. Generate the application {#generate}

<For builder="react">

Describe the application to a coding agent connected to [ToolJet MCP](/docs/build-with-ai/mcp/setup). The agent creates the data, queries and screens, and returns a link to the application.

<BuildDemo builder="react" />

</For>
<For builder="visual">

On the Home page, describe the application to [ToolJet AI](/docs/build-with-ai/generate-applications) and select **Visual builder** as the build mode.

<BuildDemo builder="visual" />

</For>

## 2. Review the application {#review}

<For builder="react">

The link opens the application in [React Builder](/docs/app-builder/react-builder/overview), where it runs with live data.

<OpenDemo builder="react" />

</For>
<For builder="visual">

ToolJet AI builds the application in [Visual Builder](/docs/app-builder/visual-builder/overview) in three stages: Data, Build and Check.

<OpenDemo builder="visual" />

</For>

## 3. Modify the application {#modify}

<For builder="react">

React Builder applications can be modified in three ways:

- **Code panel:** Edit a file in ToolJet and select **Save**.
- **ToolJet MCP:** Describe the change to the coding agent.
- **Local editor:** Open the application in [VS Code, Cursor or Windsurf](/docs/app-builder/react-builder/local-development).

<RefineDemo builder="react" />

:::info Security checks
React Builder scans the application after every change for malicious packages, exposed secrets and unsafe code. By default, critical and high severity issues block the release. See [App Security](/docs/app-builder/react-builder/security).
:::

</For>
<For builder="visual">

Visual Builder applications can be modified in two ways:

- **Canvas:** Drag a component onto the canvas and configure its properties.
- **ToolJet AI:** Describe the change in **AI chat**.

<RefineDemo builder="visual" />

</For>

## 4. Release and share the application {#release}

Promote the version to Staging and then to Production. Select **Release** to publish it, and **Share** to get the application link. See [Release and Rollback](/docs/development-lifecycle/release/release-rollback).

<For builder="react">
<ReleaseDemo builder="react" />
</For>
<For builder="visual">
<ReleaseDemo builder="visual" />
</For>

## Security and compliance

React Builder and Visual Builder run on the same enterprise-grade platform, with [SOC 2 Type II and GDPR compliance](/docs/security/compliance/), [role-based access control](/docs/user-management/role-based-access/access-control), [single sign-on](/docs/user-management/sso/overview) and [audit logs](/docs/security/audit-logs/).
