---
id: marketplace-plugin-supabase
title: Supabase
---

ToolJet connects to your Supabase database, allowing you to directly interact with your Supabase back-end from within your ToolJet application.

:::info NOTE
Before following this guide, it is assumed that you have already completed the process of [Using Marketplace plugins](/docs/marketplace/marketplace-overview#configuring-plugins).
:::

## Connection

A Supabase datasource has a **Connection type**. The connection type decides which credentials you enter and which operations you can run.

| Connection Type | Use It To | Fields |
|:----------------|:----------|:-------|
| **Secret key** | Run row operations. The key bypasses Row Level Security. | **Project URL**, **Secret key** |
| **Publishable key** | Run row operations. Row Level Security applies. | **Project URL**, **Publishable key** |
| **Connection string (PostgreSQL)** | Run SQL queries with the [Run SQL](#run-sql-connection-string) operation. | **Connection string**, **CA certificate (optional)** |

If you need both row operations and SQL queries, create two Supabase datasources: one with a key and one with a connection string.

### Connect With a Secret Key or Publishable Key

1. In your Supabase project, open the API settings.
2. Copy the **Project URL**.
3. Copy an API key. You can use the secret key (`sb_secret_...`) or the legacy `service_role` key. For Row Level Security, use the publishable key (`sb_publishable_...`) or the legacy `anon` key.

   <img className="screenshot-full img-full" style={{ marginTop: '15px' }} src="/img/marketplace/plugins/supabase/api_settings.png" alt="Supabase API Settings" />

4. In ToolJet, open the [Data Sources](/docs/data-sources/overview/) page and add a Supabase datasource. You can also click `+Add new Data source` in the query panel.
5. In **Connection type**, select **Secret key** or **Publishable key** to match the key that you copied.
6. Enter the **Project URL** and the key.
7. Click **Test Connection**.
8. Click **Save**.

<img className="screenshot-full img-l" style={{ marginBottom:'15px' }} src="/img/marketplace/plugins/supabase/connection-secret-key.png" alt="Supabase datasource with the Secret key connection type" />

### Connect With a Connection String

1. In your Supabase project, open the **Connect** dialog.
2. Copy the connection string for the **Session pooler** (port `5432`) or the **Transaction pooler** (port `6543`).
3. In the string, replace the password placeholder with your database password. If the password contains special characters, URL-encode them.
4. In ToolJet, open the [Data Sources](/docs/data-sources/overview/) page and add a Supabase datasource.
5. In **Connection type**, select **Connection string (PostgreSQL)**.
6. Paste the string into **Connection string**.
7. Optional: To verify the server certificate, paste the Supabase CA certificate into **CA certificate (optional)**.
8. Click **Test Connection**.
9. Click **Save**.

<img className="screenshot-full img-l" style={{ marginBottom:'15px' }} src="/img/marketplace/plugins/supabase/connection-string.png" alt="Supabase datasource with the Connection string (PostgreSQL) connection type" />

A pooler connection string looks like this:

```text
postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres
```

:::info
Use a pooler string. The direct connection string uses IPv6 only on free Supabase projects, so ToolJet may not be able to reach it.
:::

#### SSL

The connection uses SSL by default:

- If you add a CA certificate, ToolJet verifies the server certificate.
- If you leave **CA certificate (optional)** empty, the connection is encrypted, but the certificate isn't verified.
- To turn off SSL, add `sslmode=disable` to the connection string.

## Querying Supabase

- To perform queries on Supabase in ToolJet, click the **+Add** button in the [query manager](/docs/app-builder/connecting-with-data-sources/creating-managing-queries) located at the bottom panel of the editor.
- Select the previously configured Supabase datasource.
- In the Operation dropdown, select the desired operation type. ToolJet currently [supports](#supported-operations) six query types for Supabase interactions.
- Enter the required parameters for the selected operation and click on **Run** button to run the query.

<img className="screenshot-full img-full" src="/img/marketplace/plugins/supabase/operations.png" alt="Supabase supported operations" />

:::info
Query results can be transformed using transformations. Read our [transformations documentation](/docs/app-builder/custom-code/transform-data).
:::

## Supported Operations

You can create query for Supabase data source to perform several operations such as:

1. **[Get Rows](#get-rows)**
2. **[Create Row(s)](#create-rows)**
3. **[Update Row(s)](#update-rows)**
4. **[Delete Row(s)](#delete-rows)**
5. **[Count Rows](#count-rows)**
6. **[Run SQL (connection string)](#run-sql-connection-string)**

Operations 1 to 5 need a **Secret key** or **Publishable key** connection. **Run SQL (connection string)** needs a **Connection string (PostgreSQL)** connection. If the operation doesn't match the connection type, the query fails.

### Get Rows

#### Required Parameters

- **Table** - Database table name.

#### Optional Parameters

- **Where** - Filter rows based on a condition.
- **Sort** - Sort rows based on a column.
- **Limit** - Limit the number of rows returned.

<img className="screenshot-full img-full" src="/img/marketplace/plugins/supabase/get-rows.png" alt="Get Rows query" />

<details id="tj-dropdown">
<summary>**Example Response**</summary>

```yaml
[
  {
    "id": 1,
    "created_at": "2026-02-23T12:10:17.780412+00:00",
    "likes": 100,
    "content": "Photo post",
  },
  {
    "id": 2,
    "created_at": "2026-02-23T12:12:37.624735+00:00",
    "likes": 300,
    "content": "Reel post",
  },
]
```

</details>

### Create Row(s)

#### Required Parameters

- **Table** - Database table name.
- **Body** - Data to be inserted into the table. It should be an array of object(s).
 
Here's the **Sample Input** below :

```javascript
[
  { "content": "Photo post", "likes": 100 },
  { "content": "Reel post", "likes": 300 }
]
```
<img className="screenshot-full img-full" src="/img/marketplace/plugins/supabase/create-rows.png" alt="Create Rows query" />

<details id="tj-dropdown">
<summary>**Example Response**</summary>

```yaml
created: true
```

</details>

### Update Row(s)

#### Required Parameters

- **Table** - Database table name.
- **Columns** - Column name and value to be updated.

#### Optional Parameters

- **Where** - Update rows based on a condition. If not provided, all rows will be updated.

<img className="screenshot-full img-full" src="/img/marketplace/plugins/supabase/update-rows.png" alt="Update Rows query" />

<details id="tj-dropdown">
<summary>**Example Response**</summary>

```yaml
[
  {
    "id": 2,
    "created_at": "2026-02-23T12:20:08.623547+00:00",
    "likes": 94,
    "content": "Saved!",
  },
]
```

</details>

### Delete Row(s)

#### Required Parameters

- **Table** - Database table name.
- **Where** - Delete rows based on a condition.

#### Optional Parameters

- **Sort** - Sort rows by a column before the limit is applied.
- **Limit** - Maximum number of rows to delete.

<img className="screenshot-full img-full" src="/img/marketplace/plugins/supabase/delete-rows.png" alt="Delete Rows query" />

<details id="tj-dropdown">
<summary>**Example Response**</summary>

```yaml
deleted: true
```

</details>

### Count Rows

#### Required Parameters

- **Table** - Database table name.

#### Optional Parameters

- **Where** - Filter rows based on a condition.

<img className="screenshot-full img-full" src="/img/marketplace/plugins/supabase/count-rows.png" alt="Count Rows query" />

<details id="tj-dropdown">
<summary>**Example Response**</summary>

```yaml
count: 1
```

</details>

### Run SQL (connection string)

Runs a SQL query on the PostgreSQL database of your Supabase project. To use this operation, the datasource must use the **Connection string (PostgreSQL)** connection type.

#### Required Parameters

- **Query**: The SQL query to run.

#### Optional Parameters

- **SQL Parameters**: The values for the parameters in the query. See [Parameterized Queries](#parameterized-queries).

<img className="screenshot-full img-m" src="/img/marketplace/plugins/supabase/run-sql.png" alt="Run SQL query with a SQL parameter" />

<details id="tj-dropdown">
<summary>**Example Values**</summary>

Query:

```sql
SELECT id, content, likes FROM posts WHERE likes > :min_likes ORDER BY likes DESC
```

SQL Parameters:

| Key | Value |
|:----|:------|
| `min_likes` | `1500` |

</details>

<details id="tj-dropdown">
<summary>**Example Response**</summary>

```json
[
  {
    "id": 2,
    "content": "Behind the scenes: studio shoot",
    "likes": 3180
  },
  {
    "id": 4,
    "content": "Product launch recap",
    "likes": 2410
  },
  {
    "id": 3,
    "content": "Customer story: Northwind Traders",
    "likes": 1860
  }
]
```

</details>

:::info
Learn how to [pass dynamic values in SQL queries](/docs/app-builder/connecting-with-data-sources/sql-query-values).
:::

#### Parameterized Queries

With parameters, you pass values to the query without writing them into the SQL text. To add a parameter:

1. In the query, write `:parameter_name` where you want the value.
2. In **SQL Parameters**, click **Add SQL parameter**.
3. In the key field, enter the parameter name without the colon.
4. In the value field, enter a static value or a dynamic value in `{{ }}`.

For example, to filter the posts with a value from a Number Input component, use the query from the example above and set the value of `min_likes` to `{{ components.numberinput1.value }}`.

#### Query Timeout

A SQL query fails if it runs longer than the query timeout. The default timeout is 120000 milliseconds (2 minutes).

To change the timeout, set the following environment variable:

| Environment Variable | Default | Description |
|:---------------------|:--------|:------------|
| `PLUGINS_SQL_DB_STATEMENT_TIMEOUT` | `120000` | The maximum time, in milliseconds, that a SQL query can run. |

<br/>
---

## Need Help?

- Reach out via our [Slack Community](https://join.slack.com/t/tooljet/shared_invite/zt-2rk4w42t0-ZV_KJcWU9VL1BBEjnSHLCA)
- Or email us at [support@tooljet.com](mailto:support@tooljet.com)
- Found a bug? Please report it via [GitHub Issues](https://github.com/ToolJet/ToolJet/issues)
