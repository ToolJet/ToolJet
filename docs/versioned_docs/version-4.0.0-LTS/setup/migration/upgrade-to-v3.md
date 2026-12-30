---
id: upgrade-to-v3
title: ToolJet 3.0 Migration Guide
slug: /setup/upgrade-to-v3/
---

import { Checklist, Swap } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

ToolJet 3.0 is a **major version**, with **breaking changes** that need you to adjust your apps. This guide walks you through each one, and what to change.

:::tip Before you upgrade
Look through your apps for the features this guide says are removed or no longer supported. Fixing them ahead of time makes the upgrade much smaller. For complex apps, plan how you'll test that everything still works afterwards.
:::

## Upgrading to ToolJet 3.0 {#upgrading-to-tooljet-30}

<Anchors ids="prerequisites prerequisites-️" />

Before you upgrade:

- **Back up your database**, completely.
- **Review your apps** for the breaking and deprecated features below.
- **Upgrade a test environment first**, never production.

To get the image, see [Deployment Version](/docs/setup/choose-your-tooljet). Then work through this list. It's saved in this browser, so you can come back to it.

<Checklist id="upgrade-to-v3" title="Your 3.0 upgrade checklist" items={[
  ['backup', 'Back up your database'],
  ['test', 'Set up a test environment to upgrade first'],
  ['dynamic', 'Replace dynamic component references with static ones', '#dynamic-input-restrictions'],
  ['names', 'Rename components and queries that share a name', '#component-and-query-naming'],
  ['checks', 'Update variable checks in the property panel', '#property-panel-logic'],
  ['pages', 'Give components unique names across pages, where queries use them', '#multi-page-component-names'],
  ['kanban', 'Replace the old **Kanban Board** with the new **Kanban**', '#kanban-board'],
  ['local', 'Move local data sources to global data sources', '#local-data-sources'],
  ['constants', 'Replace workspace variables with workspace constants', '#workspace-variables'],
  ['metadata', 'Change `responseHeaders` to `metadata`', '#response-headers-and-metadata'],
  ['tjdb', 'Set up PostgREST and the ToolJet Database variables', '#tooljet-database'],
]} />

## Breaking Changes {#breaking-changes}

These changes break apps that rely on the old behavior, so fix them before you upgrade.

### Dynamic Input Restrictions {#dynamic-input-restrictions}

<Anchors ids="action-required examples-and-details" />

You can no longer build references to component names dynamically. These patterns stop working:

<Swap bad="Variables in a component name" good="A static reference">

```js
{{components[variables.componentNameVariable].value}}
```

```js
{{components.textinput1.value}}
```

</Swap>

<Swap bad="A component name built from strings" good="A static reference">

```js
{{components["textinput" + components.tabs1.currentTab].value}}
```

```js
{{components.textinput2.value}}
```

</Swap>

<Swap bad="A property chosen at runtime" good="A static property">

```js
{{components.table1[components.textinput1.value]}}
```

```js
{{components.table1.selectedRow}}
```

</Swap>

**What to do:**

- Find dynamic component references in your apps, and replace them with static ones.
- Test every component interaction after the change.

### Component and Query Naming {#component-and-query-naming}

<Anchors ids="action-required-1 details-and-examples" />

:::note
This matters only during the upgrade. Once you're on ToolJet 3.0, components and queries can share names again without any problem.
:::

If a component refers to a query with the same name, the upgrade can break that link. ToolJet used to keep one map of IDs to names for both components and queries, and 3.0 splits it in two. For example, a table named `userData` that uses a query also named `userData` may lose its data.

**What to do:**

- Find components and queries that share a name.
- Rename one of each pair for now, and note what you renamed, so you can change it back after the upgrade.
- Test the affected components and queries.

### Property Panel Logic {#property-panel-logic}

<Anchors ids="action-required-2 new-variable-access-rules" />

The ways you can read variables, and check that they exist, in the property panel have changed:

- For components, queries and page variables, at least two keys must follow `components`, `queries` or `page`.
- For variables, at least one key must follow `variables`.

These forms still work:

```js
components.textinput1.value;
components?.textinput1?.value;
components["textinput1"].value;
queries.restapi1.data;
page.variables.name;
variables["name"];
variables.name;
```

To check whether a variable exists, use `??` instead:

<Swap>

```js
{{"name" in variables}}
{{Object.keys(variables).includes("name")}}
{{variables.hasOwnProperty("name")}}
```

```js
{{variables["name"] ?? false}}
```

</Swap>

**What to do:** find the variable checks in your property panels, change them to the supported form, and test the components that use them.

### Multi-Page Component Names {#multi-page-component-names}

<Anchors ids="action-required-3 current-limitations-and-details" />

When the same component name is used on more than one page and a query uses it, the query works only on the page where it was first linked to the component.

For example, `page1` and `page2` each have a component named `textinput1`. You create a query on `page1` that uses `textinput1`. The query works on `page1`, but not on `page2`, even though `page2` has a component with the same name.

**What to do:** give components unique names across pages, or pass values to queries with query parameters instead of referring to components directly. Test the affected pages afterwards.

:::tip
In multi-page apps, use unique component names across all pages, so queries always find the right component. A future release will make component names unique across pages.
:::

## Removal of Deprecated Features {#removal-of-deprecated-features}

### Kanban Board {#kanban-board}

<Anchors ids="required-actions" />

The old, deprecated **Kanban Board** component stops working completely. Apps that still use it crash after the upgrade.

<img className="screenshot-full" src="/img/widgets/kanban/kanban.png" alt="The old Kanban Board component" />

**What to do:**

1. Find every old **Kanban Board** in your apps.
2. Build a new board with the **Kanban** component, and move its data and settings across.
3. Update the queries and workflows that used the old board.
4. Remove the old **Kanban Board**, and test the new one thoroughly.

:::caution
After the 3.0 upgrade, apps with the old Kanban Board crash and can't be used. Replace it before you upgrade.
:::

### Local Data Sources {#local-data-sources}

<Anchors ids="action-required-4 action-required-after-upgrade" />

Local data sources are no longer supported. Move each one to a global data source in your workspace, update the queries and components that use it, and test them.

If you upgrade without moving them, you'll see an error saying local data sources are no longer supported. For the steps, see the [Local Data Sources Migration Guide](/docs/3.0.0-LTS/data-sources/local-data-sources-migration).

### Workspace Variables {#workspace-variables}

<Anchors ids="action-required-5" />

Workspace variables are replaced by **workspace constants**. Constants are resolved on the server only, which keeps them secure, and you can give a role permission to create, update and delete them.

**What to do:** replace each workspace variable with a constant, update the components and queries that use it, set up role-based access for the constants, and test. For the steps, see the [Workspace Variables Migration Guide](/docs/3.5.0-LTS/security/constants/variables).

## Response Headers and Metadata {#response-headers-and-metadata}

<Anchors ids="action-required-6" />

Every data source now returns extra information as `metadata`. Before, only REST API and GraphQL did. If you read response headers, change the reference:

<Swap>

```js
{{queries.<queryName>.responseHeaders}}
```

```js
{{queries.<queryName>.metadata}}
```

</Swap>

`metadata` holds the request URL, method, headers and parameters, and the response's status code and headers. See [Metadata](/docs/data-sources/restapi/metadata-and-cookies/#metadata). Test the affected queries and components after the change.

## System Changes {#system-changes}

### ToolJet Database {#tooljet-database}

ToolJet Database is required from ToolJet 3.0. To use it, you also run PostgREST, which serves its queries. Set up these environment variables:

- [PostgREST](/docs/setup/env-vars#postgrest)
- [ToolJet Database](/docs/setup/env-vars#tooljet-database)
