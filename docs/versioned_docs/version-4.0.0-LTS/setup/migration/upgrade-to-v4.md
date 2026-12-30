---
id: upgrade-to-v4
title: ToolJet v4 Migration Guide
slug: /setup/upgrade-to-v4/
---

import { Checklist, Shift, Swap } from '@site/src/components/DeployOverview';

ToolJet v4 is the new LTS release. It includes **breaking changes** to environments, GitSync and the app builder. For each one, this guide shows how it worked in the previous LTS, how it works in v4, and what to do about it.

:::warning Before upgrading
- Back up both PostgreSQL databases, **PG_DB** and **TOOLJET_DB**. See [Upgrading ToolJet to the LTS Version](/docs/setup/upgrade-to-lts/#prerequisites).
- Upgrade a staging instance first, and check your apps there before you upgrade production.
:::

Work through the list as you go. It's saved in this browser, so you can come back to it.

<Checklist id="upgrade-to-v4" title="Your v4 upgrade checklist" items={[
  ['backup', 'Back up `PG_DB` and `TOOLJET_DB`', '/docs/setup/upgrade-to-lts/#prerequisites'],
  ['staging', 'Upgrade a staging instance, and check your apps there'],
  ['gitsync-drafts', 'GitSync: in each app, save every draft version but one', '#gitsync'],
  ['gitsync-app', 'GitSync: set up a GitHub or GitLab app, and reconnect GitSync', '#gitsync'],
  ['gitsync-repo', 'GitSync: create a new, empty repository, and sync your apps to it', '#gitsync'],
  ['drafts', 'Create a new draft to keep editing modules, ToolJet Database and workflows', '#environments-for-modules-tooljet-database-and-workflows'],
  ['mobile', 'Check every auto layout page on a phone, or with `?layout=mobile`', '#mobile-auto-layout-high-severity'],
  ['runjs-copy', 'RunJS: copy `queries` data before you change it', '#runjs-queries-are-live-and-read-only-high-severity'],
  ['runjs-old', 'RunJS: store a query’s value before `await run()`, where you need the old one', '#runjs-queries-are-live-and-read-only-high-severity'],
  ['modal', 'Remove workarounds after `await components.<modal>.open()`', '#modal-open-waits-for-the-modal-low-severity'],
]} />

## Platform Changes {#platform-changes}

### Environments for Modules, ToolJet Database, and Workflows {#environments-for-modules-tooljet-database-and-workflows}

<Shift
  before="Modules, ToolJet Database and workflows had no environments of their own. Their single environment was used in every environment of an app."
  after="That single environment becomes the **production** environment, and it's released."
/>

**What to do:** nothing, for production: your apps work as before. To keep editing, create a new draft.

### GitSync {#gitsync}

<PlanBadge type="team" />

GitSync changes in three ways.

<Shift
  before="GitSync could connect over SSH."
  after="Git over SSH isn't supported. Connect ToolJet through a GitHub or GitLab app. Support for Bitbucket and Azure is coming."
/>

**What to do:** on GitHub or GitLab, set up the app and reconnect GitSync. On any other provider, stay on the current LTS until your provider is supported.

<Shift
  before="The repository held a folder of apps."
  after="The repository is split into individual components and queries, so you get a conflict only when two people edit the same element."
/>

**What to do:** create a new, empty repository, and sync all your apps to it again.

<Shift
  before="With GitSync on, an app could have several draft versions."
  after="With GitSync on, an app has only one draft version: the draft is the tip of `main`, and there can be only one tip."
/>

**What to do:** in each app, save every draft version but one, so the app syncs to Git.

To set it up, see [GitHub configuration](/docs/development-lifecycle/gitsync/connect-to-git-repo/github-config), [GitLab configuration](/docs/development-lifecycle/gitsync/connect-to-git-repo/gitlab-config), and [Version Control with Git](/docs/development-lifecycle/gitsync/versioning).

## App Builder Changes {#app-builder-changes}

### Mobile Auto Layout {#mobile-auto-layout-high-severity}

Mobile auto layout has been reworked.

<Shift
  impact="high"
  before="Auto layout ran only in the app builder's mobile view. It moved root-level components up to fill gaps, keeping their desktop position and width, and saved the result. The app showed the saved mobile layout as it was."
  after="Every component visible on mobile is stacked full width, with 10 px gaps, inside containers too. Components hidden on mobile are left out. The app rebuilds this layout each time it shows an auto layout page, and ignores saved mobile layouts. Opening the mobile view in the app builder overwrites and saves the mobile layout."
/>

**What to do:**

1. Check every page that has auto layout turned on, on a phone, or by adding `?layout=mobile` to the app's URL. Auto layout is on by default for pages created since December 2023.
2. If full-width stacking doesn't suit a page, turn off auto layout for that page in the app builder's mobile view, and arrange its components by hand.

Your previous mobile arrangement isn't restored.

### RunJS `queries` Are Live and Read-Only {#runjs-queries-are-live-and-read-only-high-severity}

RunJS now reads the values that queries expose directly.

<Shift
  impact="high"
  before="`queries` in RunJS was a copy taken when the script started. Its values stayed stale after `await run()`, and you could assign to it or change it in place."
  after="Fields in `queries` are read-only, and always return the latest value, after `await run()` too. Assignments are silently ignored, and changing data in place, for example with `push`, `sort` or `splice`, is likely to throw an error. Resetting or running a query also clears `error`, `metadata`, `request` and `response`."
/>

**What to do:** find RunJS code that assigns to `queries.<name>.*`, or changes `queries.<name>.data` in place, and make a copy first:

<Swap>

```js
queries.getUsers.data.sort((a, b) => a.name.localeCompare(b.name));
```

```js
const rows = [...queries.getUsers.data];
rows.sort((a, b) => a.name.localeCompare(b.name));
```

</Swap>

If your code needs the old value after `await queries.getUsers.run()`, store it in a variable before you run the query:

<Swap bad="Now gets the new rows" good="Keeps the old rows">

```js
await queries.getUsers.run();
const previousRows = queries.getUsers.data;
```

```js
const previousRows = queries.getUsers.data;
await queries.getUsers.run();
```

</Swap>

### Modal `open()` Waits for the Modal {#modal-open-waits-for-the-modal-low-severity}

A modal's `open()` now resolves once its children have mounted.

<Shift
  impact="low"
  before="`await components.modal1.open()` resolved at once, with `undefined`, before the modal's children mounted. `components` in RunJS was a copy taken when the script started."
  after="`open()` resolves `true` once the modal has opened, which can take up to 1 second, or `false` if the modal closes first. `components` in RunJS always returns the latest value."
/>

**What to do:**

- Remove workarounds such as a `setTimeout` after `await components.modal1.open()`. Scripts can now pause for up to 1 second while the modal opens.
- If a script uses the value `open()` returns, handle both `true`, for opened, and `false`, for closed before it finished opening.
