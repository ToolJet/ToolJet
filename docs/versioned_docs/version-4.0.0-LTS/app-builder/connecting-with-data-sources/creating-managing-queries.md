---
id: creating-managing-queries
title: Creating and Managing Queries
sidebar_label: Overview
---

A query connects your application to a **[datasource](/docs/data-sources/overview)**. You can use a query to get data from a datasource, change data in it, or run your own JavaScript or Python code.

You create and edit queries from **Queries** in the left sidebar of the App Builder.

<img className="screenshot-full img-full" src="/img/app-builder/connecting-with-datasouces/query-panel-v2.png" alt="App Builder: Query Panel"/>

## The Queries Panel and the Query Editor

To open the **Queries** panel, click **Queries** in the left sidebar. The panel lists every query in your application. You can search, filter and sort the queries, and group them into **[folders](/docs/app-builder/connecting-with-data-sources/query-folders)**.

When you select a query in the list, the query editor opens on the right. The query editor has three tabs:

| Tab | Description |
|:----|:------------|
| **Setup** | Select the datasource and write the query. |
| **Transformation** | Change the query result with JavaScript or Python before your application uses it. See **[Transforming Data](/docs/app-builder/connecting-with-data-sources/transforming-data)**. |
| **Settings** | Choose when the query runs, and add confirmations, notifications and events. See **[Query Settings](/docs/app-builder/connecting-with-data-sources/query-settings)**. |

RunJS, RunPy and workflow queries don't have a **Transformation** tab.

To test the query while you build it, use the **Run** (▷) and **Preview** buttons next to the tabs. See **[Preview and Run](/docs/app-builder/connecting-with-data-sources/preview-and-run)**.

## Creating a Query

1. In the **Queries** panel, click **Add**.
2. Select a datasource from the list. To connect a datasource that isn't in the list, click **Add new data source**.

<img className="screenshot-full img-l" src="/img/app-builder/connecting-with-datasouces/create-query-v2.png" alt="App Builder: Create queries"/>

The new query opens in the query editor.

## Writing the Query

You write the query in the **Setup** tab. The fields in this tab depend on the datasource. For example:

- A PostgreSQL query has an editor where you write SQL.
- An Amazon S3 query asks you to select an operation, such as **Upload object**, and then fill in its fields, such as the bucket and the key.
- A RunJS query has an editor where you write JavaScript.

To see the fields for a datasource, open its page in **[Data Sources](/docs/data-sources/overview)**.

You can pass values from components and other queries into the fields with `{{ }}`. You can also add parameters to a query. See **[Use Query Parameters](/docs/app-builder/connecting-with-data-sources/use-custom-parameters)**.

To move the query to another datasource of the same type, select it in the **Source** field.

## Managing Queries

To manage a query, click the **⋮** menu next to it in the **Queries** panel. The menu has these options:

| Option | Description |
|:-------|:------------|
| **Rename** | Changes the name of the query. You can also double-click the name of the selected query in the **Queries** panel. |
| **Duplicate** | Creates a copy of the query. |
| **Move to a folder** | Moves the query into a folder. See **[Query Folders](/docs/app-builder/connecting-with-data-sources/query-folders)**. |
| **View dependencies** | Opens the **Dependencies** panel, which shows the components, queries and other items that are linked to the query. |
| **Query permission** | Lets you choose which users or groups can run the query. See **[Query Permissions](/docs/app-builder/connecting-with-data-sources/query-permissions)**. |
| **Delete** | Deletes the query. |
