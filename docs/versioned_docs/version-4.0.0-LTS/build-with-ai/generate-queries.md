---
id: generate-queries
title: Query Generation
---

import { Anchors } from '@site/src/components/EnvVars';

ToolJet AI writes queries as well as screens. When it builds an app, it creates the queries the app needs and connects them to the components. You can also ask it for one query at a time: a new query, a change to an existing one, or only its transformation. The query it writes is a real query in the query panel, with its data source, parameters and settings filled in, so you can open it, run it and keep editing it by hand.

<Anchors ids="generate-query" />

## Asking for a New Query

Open the AI chat in the App Builder and describe the data you need, and from where. Name the data source, or [@mention it](./referencing-app-resources.md#mentioning-data-sources) so the AI uses exactly that one. For example:

> Add a query that lists the open work orders for the selected site, newest first.

The AI adds the query, and connects it to a component when your request asks for it.

## Changing an Existing Query

To change a query, mention it with `@` and describe the change. The AI changes that query in place, rather than creating a new one, so the components that read it keep working.

<img className="screenshot-full img-s" src="/img/build-with-ai/mentions/mention-query.png" alt="The AI chat message box starting with the mention @listWorkOrders, followed by a request to return only work orders that aren't completed, sorted by due date" />

To change only how a query's results are shaped, mention its transformation as `<query name>.transformation`. The AI then edits the transformation and leaves the rest of the query as it is. See [@mention in AI Chat](./referencing-app-resources.md).

## Tips for Better Queries

- **Name the data.** A table name, an API endpoint or the fields you need gives the AI far less to guess than a general description.
- **Say what should happen to the result.** Sorting, filtering, a limit or a join is easier to get right in the query than to fix afterwards.
- **Keep query names descriptive.** The AI reads the names of your queries to understand the app, so `listOpenWorkOrders` helps it more than `query3`.
- **Run the query afterwards.** Check the result in the query panel's preview before you build on it.

<Anchors ids="generating-code auto-sort-queries" />
