---
id: use-custom-parameters
title: Use Query Parameters
---

You often need a query to fetch different data based on user input, component state, or other logic. Custom parameters allow you to pass dynamic values into a query, making it reusable without hard-coding values.

Let's say you have a query that fetches employee details based on department. Instead of creating a separate query for each department, you can define a parameter like `departmentName`, and use it to filter results dynamically.

## Adding Custom Parameters

1. In the **Queries** panel, select the query you want to add custom parameters to.
2. In the **Setup** tab, find **Parameters**.
3. Click **Add** to add a custom parameter.
4. For each parameter, specify:
    - **Name:** Identifier for the parameter.
    - **Value:** The default value of the parameter. It can be a constant string, number, or object.

<img className="screenshot-full img-l" src="/img/how-to/custom-parameters/param-1-v2.png" alt="How to: use custom parameters" />

## Syntax for Utilizing Parameters

Use `parameters.<identifier>` in your query to employ custom parameters. Note that parameters can only be used within the query where they are defined.

<img  className="screenshot-full img-m" src="/img/how-to/custom-parameters/param-2-v2.png" alt="How to: use custom parameters" />

## Example: Create Row in ToolJetDB with Custom Parameters

Let's assume we have a ToolJetDB table with the following columns: `name`, `email`, and `contact`. We will create a new row in the table using custom parameters.

- Create a new ToolJetDB query named `addCustomer`. Select the table in **Table name**, and select **Create row** in **Operations**.

- Add the following parameters:
  1. **name:** `name` and **value:** `Shubh`
  2. **name:** `email` and **value:** `shubh@email.com`
  3. **name:** `contact` and **value:** `1234567890`

- Add the columns to the query and use the custom parameters to set the values.

  | Column | Value |
  | ------ | ----- |
  | name   | `{{parameters.name}}` |
  | email  | `{{parameters.email}}` |
  | contact| `{{parameters.contact}}` |

  <img className="screenshot-full img-m" src="/img/how-to/custom-parameters/param-3-v2.png" alt="How to: use custom parameters" />

- Finally, execute the query to create a new row in the ToolJetDB table with the values provided in the custom parameters.

## Example: Providing Custom Parameters Using Events

In this example, we will demonstrate how to use custom parameters in a query by providing values from an event. We will use execute a REST API query and on its success, we will execute the ToolJetDB query to create a new row with the response data.

1. **Create a REST API Query** named `getUsers`:
   - Method: `GET`
   - URL: `https://reqres.in/api/users?page=2`

2. **Add a Success Event** in the **Settings** tab of `getUsers`:
   - Event: `Query Success`
   - Action: `Run query`
   - Query: `addCustomer`
   - Parameters: The parameters that you have added to the query will automatically be available in the event.
      1. **name:** `{{queries.getUsers.data.data[0].first_name}}` This will use the first name from the first record of the response data.
      2. **email:** `{{queries.getUsers.data.data[0].email}}` This will use the email from the first record of the response data.
      3. **contact:** `1234567890` provided as a constant value just for demonstration.

3. **Execute the REST API query and observe the new row created in the ToolJetDB table.**

**Note:** You can also use parameters in JavaScript queries. Learn more about [JS Query Parameter](/docs/data-sources/run-js/#parameters-in-run-javascript-code). 

<img className="screenshot-full img-s" src="/img/how-to/custom-parameters/param-4-v2.png" alt="How to: use custom parameters" />

## Running Queries with Callbacks

When running a query programmatically using `queries.<queryName>.run()`, you can pass an optional second argument with `onSuccess` and `onFailure` callbacks to handle the result inline — without wiring up separate event handlers.

**Syntax:**

```js
queries.<queryName>.run(
  { param1: value1, param2: value2 },  // parameters (first argument)
  {                                     // options (second argument, optional)
    onSuccess: (data) => {
      // runs when the query completes successfully
      // 'data' contains the query result
    },
    onFailure: (error) => {
      // runs when the query fails
      // 'error' contains error information
    }
  }
)
```

Both `onSuccess` and `onFailure` are optional — include only the ones you need.

**Example:**

```js
queries.submitOrder.run(
  { orderId: components.orderTable.selectedRow.id },
  {
    onSuccess: (data) => {
      actions.showAlert('success', `Order ${data.orderId} submitted`);
      queries.refreshOrders.run();
    },
    onFailure: (error) => {
      actions.showAlert('error', 'Submission failed — please try again');
    }
  }
);
```

If no parameters are needed, pass an empty object or omit the first argument entirely and pass only the options:

```js
queries.fetchReport.run({}, {
  onSuccess: (data) => components.reportViewer.setData(data)
});
```
