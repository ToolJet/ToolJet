---
id: query-library
title: Query Library
---

<PlanBadge type="pro" />

The **Query library** is a workspace-level collection of reusable queries. You write a query once in the library, and then you use it in any application, module or workflow in the same workspace. Each library query has its own versions, so you can change it without breaking the applications that already use it.

You can use the query library when more than one application needs the same data, for example a query that gets open tickets or updates an order status. Instead of copying the query into each application, every application points to the same library query and passes its own values in through inputs.

## How It Works

A query library setup has three parts:

| Part | Description |
|:-----|:------------|
| **Library query** | A query that lives in the workspace's query library. It runs on a datasource, such as PostgreSQL or REST API, or as RunJS. |
| **Inputs** | Named values that the library query reads as `{{input.<name>}}`. Each application, module or workflow that uses the query supplies its own values for them. |
| **Library version** | A saved snapshot of the library query. An application doesn't follow the latest edit: each query that uses the library picks one version. |

In an application, you add a library query the same way you add any other query, with **Query library** as the source. The application query keeps its own name, transformation and settings, such as **Run this query on application load**, and it runs the library version it points to.


## Open the Query Library

1. On the ToolJet dashboard, go to **Applications**.
2. Select the **Query library** tab.
    <img className="screenshot-full img-full" style={{ marginTop: '15px' }} src="/img/app-builder/query-library/dashboard-query-library-tab.png" alt="ToolJet dashboard with the Query library tab highlighted" />

The page has three columns: the list of library queries and folders on the left, the query editor in the middle, and the **Used by** panel on the right.

<img className="screenshot-full img-full" style={{ marginTop: '15px' }} src="/img/app-builder/query-library/query-library-page.png" alt="Query library page with a folder tree, a PostgreSQL query in the editor and the Used by panel" />

## Create a Library Query

1. In the query library, click **+** next to the search box.
2. Select the datasource for the query.
3. Write the query the same way you write it in an application. To rename it, click the query name at the top of the editor.
4. Click **Preview** to run the query and check the result.

Your changes are saved automatically to the query's draft. A new query starts with a draft named **v1**.

:::note
You can't create Run Python code or Run Workflow queries in the query library.
:::

### Add Inputs

Inputs let each application pass its own values into the library query.

1. In the **Inputs** section of the editor, click **Add**.
2. Enter a name for the input and, optionally, a default value.
3. Refer to the input in the query as `{{input.<name>}}`.

For example, the query in the image above has the inputs `status` and `max_rows`, and it passes them to SQL parameters as `{{input.status}}` and `{{input.max_rows}}`.

A library query can't read components, other queries, variables or any other state of the application that uses it. To use a value from the application, add an input for it. A library query can still read workspace constants and the current user with `{{globals.currentUser}}`.

## Manage Versions

The version menu at the top of the editor lists the query's drafts and saved versions. Each environment has its own tab: **Development**, **Staging** and **Production**.

<img className="screenshot-full img-s" style={{ marginTop: '15px' }} src="/img/app-builder/query-library/version-menu.png" alt="Version menu of a library query with a draft v2 and a released v1" />

Drafts, saved versions, promotion and release work the same way as for application versions. For details, see [Version Control](/docs/development-lifecycle/release/version-control).

When you click **Preview** in the query library, the query runs the selected draft or version in the environment that's selected in the version menu.

## Use a Library Query in an Application

1. Open the application and go to the **Queries** panel.
2. Click **Add** and select **Query library**.
3. Under **Library query**, select a query.
4. Under **Version**, select the version to use. The released version is selected by default.
5. Under **Inputs**, enter a value or an expression for each input, for example `{{components.statusFilter.value}}`.
6. Click **Create query**.

<img className="screenshot-full img-m" style={{ marginTop: '15px' }} src="/img/app-builder/query-library/app-library-query.png" alt="Application query that uses the get_tickets_by_status library query" />

The query shows a **Query library** badge in the query list. You can run it, bind its results and set its transformation and settings like any other query. To edit the library query itself, click **Open in library**.

If the library releases a newer version, the **Version** field shows a **Use released &lt;version&gt;** link. Click it to switch the query to the released version.

You can also select a draft to test a change before it's saved. An application can't be released while one of its queries uses a draft.

## Add an Existing Query to the Library

You can move a query from an application into the query library.

1. In the **Queries** panel of the application, click the **⋮** menu of the query.
2. Select **Add to query library**.
3. Check the **Library query name**.
4. Check the **Inputs**. Each value that the query reads from the application, such as a component or a variable, becomes an input.
5. Click **Add to library**.

<img className="screenshot-full img-m" style={{ marginTop: '15px' }} src="/img/app-builder/query-library/add-to-library.png" alt="Add to query library dialog with one input made from an application variable" />

ToolJet creates the library query, and the application query starts to use it, with the original values filled in as inputs.

## Use a Library Query in a Workflow

In the workflow editor, add a new node and select **Query library**. Select the query, version and inputs the same way you do in an application, then click **Create node**.

Workflows can't use RunJS library queries, and you can't add a library query to an agent node as a tool. To move a workflow query node into the library, select **Add to query library** in the node's menu.

## See Where a Query Is Used

The **Used by** panel on the query library page lists the applications, modules and workflows that use the selected query. For each one, the panel shows:

- **App version**: the version of the application, module or workflow.
- **Query**: the name of the query that uses the library query.
- **Library version**: the library version it uses, and its environment.

Click a name to open it in a new tab.

You can't delete a library query while an application, module or workflow uses it.

## Release and Promote Applications

Library queries add two checks when you release or promote an application or a module:

- **Release:** each library query that it uses must point to that query's released version. Queries that use a draft block the release.
- **Promote:** each library version that it uses must already be in the target environment. Promote the library version first.

When you export an application, the library queries that it uses are included in the export. When you import it into another workspace, ToolJet adds the library queries and versions that the workspace doesn't have yet.
