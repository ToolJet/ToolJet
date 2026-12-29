---
id: accessing-query-results
title: Accessing Query Results
---

Once your query is created and executed, the next step is to actually use the data, whether you’re displaying it in a table, populating dropdowns, or using it in logic for another query. Let’s walk through how you can work with query results.

To better understand what your query is returning, use the **Inspector** tab at the bottom of the App Builder. Click **Inspector**, then select your query under **Queries**. You'll find the following keys:
-	**data**: The processed response returned from the query. This is the data you typically bind to components.
-	**rawData**: The original API response. It's useful for debugging.
-	**isLoading**: A boolean indicating whether the query is currently running. Great for showing loaders or disabling buttons during fetches.

<img className="screenshot-full img-full" src="/img/app-builder/accessing-query-data/inspector-v2.png" alt="App Builder: Inspector"/>

<br/>

You can pass query results to a component by using the `{{ }}` syntax. For example, if you have a query named *getEmployees*, you can pass its data to a Table component by setting the table's data property to `{{queries.getEmployees.data}}`. Learn more about binding queries to components [here](/docs/app-builder/connecting-with-data-sources/binding-data-to-components).

### Quick Actions
When you select an item in the **Inspector**, the buttons at the top of the details pane let you copy its path or its value:
1. **Copy path**: Copies the full path (e.g., `{{queries.getEmployees.data}}`) so you can reference it directly into component fields.
2. **Copy value**: Copies the actual data returned, useful when inspecting values or mocking responses.

You can use them to wire up your data to components.