---
id: query-settings
title: Query Settings
---

Query settings control when and how a query runs. You can find them under the **Settings** tab in the query editor.

## Run This Query on Application Load

You can use this when you want data to be available as soon as the page loads, like auto-fetching a user’s dashboard data or populating dropdown options without requiring user input.

## Run This Query Periodically

You can use this to run a query again at a fixed time interval, for example to keep a dashboard up to date or to check the status of a job. Periodic runs start after the first run of the query. To start them when the application opens, also turn on **Run this query on application load**.

If the query runs from an event or you run it manually, the countdown to the next periodic run starts again.

When you turn on the toggle, you can configure the following settings:

| Setting | Description |
|---|---|
| **Time interval (ms)** | The time between runs, in milliseconds. For example, enter `60000` to run the query every minute. If you leave the field empty, the query doesn't run periodically. |
| **Pause after failures** | The number of failed runs in a row after which periodic runs stop. Leave it `0` or empty if you never want them to pause. To start periodic runs again, run the query. |
| **Keep running when the browser tab is inactive** | Off by default. When it's off, periodic runs pause while the browser tab of the application is inactive. The query runs once when your users return to the tab. |

If you want to turn periodic runs on or off with a condition, click **fx** next to the toggle. Then enter an expression that resolves to a boolean, for example `{{components.autoRefresh.value}}`. You can also use `{{}}` expressions in the **Time interval (ms)** and **Pause after failures** fields.

<img className="screenshot-full img-m" style={{ marginBottom:'15px'}} src="/img/app-builder/connecting-with-datasouces/run-periodically.png" alt="App Builder: Run this query periodically settings"/>

## Request Confirmation Before Running Query

For actions that modify or delete data, enable this to prompt users for confirmation before the query runs. It acts as a safeguard against accidental clicks that could alter critical records.

**Static toggle**: Switch the toggle on to always prompt for confirmation.

**fx (dynamic expression)**: Click the **fx** button next to the toggle to switch to expression mode. When fx is active, the toggle is visually disabled and a code input appears where you can enter any expression that resolves to a boolean. For example, `{{globals.currentUser.groups.includes('admin')}}` would only prompt users in the `admin` group. Toggling fx off evaluates the current expression to a boolean so no state is lost.

**Confirmation message**: When confirmation is enabled (either via the static toggle or fx), a **Confirmation message** field appears below. Enter any text here to replace the default prompt. The field supports `{{}}` expressions, so messages can be dynamic, for example `Delete {{components.table1.selectedRow.name}}?`. If left empty, the default message is shown: *Do you want to run this query - queryName?*

<img className="screenshot-full img-m" style={{ marginBottom:'15px'}} src="/img/app-builder/connecting-with-datasouces/confirm-v2.png" alt="App Builder: confirmation dialog"/>

## Show Notification on Success

Let users know when actions are completed successfully. This improves UX by giving real-time feedback. You can customize the message and how long it stays visible.
<img className="screenshot-full img-m" style={{ marginBottom:'15px'}} src="/img/app-builder/connecting-with-datasouces/notification-v2.png" alt="App Builder: notification on query run"/>

## Retry on Network Errors

This setting is only available for REST API queries. Here, you get an option to automatically retry REST API requests in case of certain network errors or specific HTTP status codes. By default, it retries a failed API request up to 3 times before marking it as failed. Refer to [REST API Documentation](/docs/data-sources/restapi/querying-rest-api/#retry-on-network-errors) for more details.

## Disable Query

Use this to conditionally prevent a query from running. Enter a code expression in the **Disable query** field. When the expression resolves to `true`, the query is blocked from executing.

```js
// Example: disable during an active edit session
{{components.editModeToggle.value === true}}
```

When a disable expression is set, the optional **Disable message** field becomes active. Enter a message here to be surfaced to end users when they attempt to run the disabled query. If left empty, the default message is: *This query is disabled*.

```js
// Example: dynamic disable message
Editing is in progress. Save your changes before running this query.
```

:::tip
Leave the **Disable query** field empty to keep the query always enabled.
:::
