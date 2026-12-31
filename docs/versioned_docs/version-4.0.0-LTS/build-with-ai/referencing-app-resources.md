---
id: referencing-app-resources
title: "@mention in AI Chat"
---

import { Anchors } from '@site/src/components/EnvVars';

When you ask ToolJet AI for a change, it works out from your words which part of the app you mean. An @mention removes the guesswork: you point at the exact component, query or data source, and the AI works on that one. Mentions are most useful in a busy app, where several components have similar names, and when you want the AI to leave everything else alone.

<Anchors ids="ways-to-reference-app-resources" />

## Typing @ in the Chat {#typing--in-chat}

Type `@` in the AI chat's message box to see what you can mention: the app's data sources, its components with the page each one is on, and its queries. Keep typing to filter the list, then press **Enter** or click an item to add it to your message.

<img className="screenshot-full img-s" src="/img/build-with-ai/mentions/mention-list.png" alt="The mention list in the AI chat filtered by work, showing the workOrdersTable component and the listWorkOrders and updateWorkOrder queries" />

What you can mention:

- **Components**, such as a table, a form or a button, to ask the AI to change them.
- **Queries**, to ask the AI to change a query or build on it.
- **Transformations**, written as `<query name>.transformation`, to change only that query's transformation and nothing else about the query. Only queries that support transformations are listed.
- **Data sources**, or a single table in a database, to tell the AI which data to build with. See [Mentioning Data Sources](#mentioning-data-sources).

Hover over a mention in your message to see what it refers to.

## Mentioning a Component From the Canvas {#selecting-from-the-canvas-or-query-panel}

When you can see the component but don't remember its name, select it on the canvas and click **Mention in chat** in the toolbar above it. You can also select several components and mention them together.

<img className="screenshot-full img-s" src="/img/build-with-ai/mentions/mention-in-chat-toolbar.png" alt="The toolbar above a selected component on the canvas, with the Mention in chat tooltip on its AI icon" />

The mention is added to the message box, and you type the rest of your request after it.

<img className="screenshot-full img-s" src="/img/build-with-ai/mentions/mention-in-message.png" alt="The AI chat message box starting with the mention @kpiOverdue, followed by the change request" />

## Mentioning Data Sources

You can mention data sources in the AI chat of the App Builder and the Module Builder, and in the prompt boxes on the Home page and the Modules page. In those two prompt boxes, data sources are the only things you can mention, because the app or module doesn't exist yet.

When you mention a data source, the AI builds with it instead of asking you which one to use, and it skips exploring data you've already pointed it to. If the AI still needs you to pick the app's main data source, it offers only the ones you mentioned.

To mention a single table, type `@`, select the database in the list, then select the table. Mentioning a table also brings its data source into scope. You can pick tables in PostgreSQL, MySQL, MS SQL Server, Snowflake and Databricks, and collections in MongoDB. Other data sources are mentioned as a whole.

These data sources can be mentioned: PostgreSQL, MySQL, MS SQL Server, MongoDB, Snowflake, Databricks, BigQuery, OpenAPI, Google Calendar, Gmail, HubSpot, ServiceNow, QuickBooks and OpenAI. ToolJet Database and REST API data sources can't be mentioned; to build on them, name the tables or the API in your prompt instead.
