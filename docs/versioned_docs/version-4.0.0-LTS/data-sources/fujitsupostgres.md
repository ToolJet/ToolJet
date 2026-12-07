---
id: fujitsupostgres
title: Fujitsu Enterprise Postgres
---

ToolJet can connect to Fujitsu Enterprise Postgres databases to read and write data. After connecting, the datasource supports:

- Running SQL queries, including parameterized queries
- Reading, creating, updating, deleting and upserting rows in GUI mode, without writing SQL
- Bulk inserting, updating and upserting rows by primary key

## Connection

To add the datasource, click **+ Add new Data source** in the query panel, or open the **[Data Sources](/docs/data-sources/overview)** page from the ToolJet dashboard, and select **Fujitsu Enterprise Postgres**.

The datasource supports two connection types:

- **[Manual connection](#manual-connection)**
- **[Connection string (encoded)](#connection-string)**

:::info
The database **Host/IP** must be reachable from the ToolJet server. On ToolJet Cloud, whitelist ToolJet's IP on the database server.
:::

### Manual Connection

Select **Manual connection** as the connection type and enter the following details:

| Field | Description |
|:------|:------------|
| **Host** | Hostname or IP address of the database server. |
| **Port** | Port of the database server. Defaults to `27500`, the Fujitsu Enterprise Postgres default. |
| **Database** | Name of the database to connect to. |
| **Username** | Database user. |
| **Password** | Password of the database user. |
| **Connection options** | Optional key-value pairs passed to the database client. |
| **SSL/TLS** | On by default. See [SSL/TLS](#ssltls). |
| **SSH tunnel** | Off by default. See [SSH Tunnel](#ssh-tunnel). |
| **Allow dynamic connection parameters** | Off by default. See [Dynamic Connection](#dynamic-connection). |

<img className="screenshot-full img-full" src="/img/datasource-reference/fujitsupostgres/manual-connection.png" alt="Fujitsu Enterprise Postgres manual connection" style={{ marginBottom:'15px' }} />

A dedicated database user for ToolJet is recommended, so that ToolJet's access can be limited to what the applications need.

### Connection String

Select **Connection string (encoded)** as the connection type and paste the connection string, for example:

```text
postgres://username:password@hostname:27500/database?sslmode=require
```

ToolJet fills in **Host**, **Port**, **Database**, **Username**, **Password** and **SSL/TLS** from the string. These fields can still be edited, and ToolJet connects using their values. **Connection options**, **SSL/TLS**, **SSH tunnel** and **Allow dynamic connection parameters** work the same way as in a manual connection.

<img className="screenshot-full img-full" src="/img/datasource-reference/fujitsupostgres/connection-string.png" alt="Fujitsu Enterprise Postgres connection string" style={{ marginBottom:'15px' }} />

:::info
Special characters in the username, password or database name must be URL-encoded. Use a tool such as [URL Encoder/Decoder](https://meyerweb.com/eric/tools/dencoder/) to encode them.
:::

### SSL/TLS

**SSL/TLS** is on by default. Turn it off if the database server doesn't accept SSL connections. When it's on, select the **SSL certificate** type:

- **CA certificate**: Verifies the server certificate against the **CA cert** provided.
- **Self-signed certificate**: Enter the **Client key**, **Client cert** and **Root cert**.
- **None**: Encrypts the connection without verifying the server certificate.

### SSH Tunnel

An SSH tunnel connects ToolJet to a database inside a private network through an SSH server. To set it up, turn on **SSH tunnel** and enter:

- **SSH host**: Hostname or IP address of the SSH server.
- **SSH port**: Port of the SSH server. Defaults to `22`.
- **SSH username**: User on the SSH server.
- **Authentication type**: Select one of the following:
  - **Private key**: Enter the **SSH private key**, and the **SSH passphrase** if the key has one.
  - **Password**: Enter the **SSH password**.

All queries then run through the tunnel.

### Dynamic Connection

Dynamic connection parameters let one datasource connect to different hosts or databases, for example one per tenant or environment, by setting them in each query.

To use them, turn on **Allow dynamic connection parameters**. Each query then shows **Host** and **Database** fields. Leave a field empty to use the value from the datasource configuration.

<img className="screenshot-full img-m" src="/img/datasource-reference/fujitsupostgres/dynamic-connection.png" alt="Host and Database fields in a Fujitsu Enterprise Postgres query" style={{ marginBottom:'15px' }} />

:::caution
The **Host** and **Database** overrides don't apply when the datasource uses **Connection string (encoded)**. Use **Manual connection** to override them.
:::

## Querying in SQL Mode

1. Create a new query and select the Fujitsu Enterprise Postgres datasource.
2. Select **SQL mode** and enter the query.
3. Click **Preview** to see the output, or **Run** to run the query.

<img className="screenshot-full img-m" src="/img/datasource-reference/fujitsupostgres/sql-query.png" alt="Fujitsu Enterprise Postgres query in SQL mode" style={{ marginBottom:'15px' }} />

### Parameterized Queries

Parameterized queries pass values into SQL safely and prevent SQL injection:

1. Use `:parameter_name` as a placeholder in the query.
2. In the **SQL Parameters** section below the editor, add a key-value pair for each parameter. The key is the parameter name without the colon.
3. Set the value to a static value or a dynamic value with `{{ }}`.

**Example**

```sql
SELECT * FROM customers WHERE city = :city;
```

SQL Parameters:

- Key: `city`
- Value: `Tokyo`, or a dynamic value such as `{{ components.cityInput.value }}`

<img className="screenshot-full img-m" src="/img/datasource-reference/fujitsupostgres/parameterized-query.png" alt="Fujitsu Enterprise Postgres parameterized query" style={{ marginBottom:'15px' }} />

### Row Level Security

Server-side row level security restricts the rows a query returns based on custom groups or default user roles. Refer to the [Setup Row Level Security](/docs/app-builder/dynamic-access-rule/row-level-security) guide for more information.

## Querying in GUI Mode

1. Create a new query and select the Fujitsu Enterprise Postgres datasource.
2. Select **GUI mode**.
3. Select the **Operation**, then the **Table**, and the **Schema** where the operation shows it.
4. Fill in the parameters for the operation.
5. Click **Preview** to see the output, or **Run** to run the query.

### List Rows

Returns rows from the selected table.

**Optional Parameters**

- **Filter**: Returns only rows that match the conditions.
- **Sort**: Orders rows by one or more columns.
- **Aggregate**: Calculates values such as count, sum or average on columns.
- **Group by**: Groups rows that have the same values in the selected columns.
- **Limit**: Maximum number of rows to return.
- **Offset**: Number of rows to skip before returning results.

<img className="screenshot-full img-m" src="/img/datasource-reference/fujitsupostgres/gui-list-rows.png" alt="Fujitsu Enterprise Postgres List rows in GUI mode" style={{ marginBottom:'15px' }} />

### Create Row

Inserts a row into the selected table.

**Required Parameters**

- **Columns**: Columns and the values to insert.

### Update Rows

Updates the rows that match the filter.

**Required Parameters**

- **Columns**: Columns and their new values.

**Optional Parameters**

- **Filter**: Conditions that select the rows to update.
- **Allow this query to update multiple rows**: Lets the query update more than one row.
- **Consider query that updates zero records as success**: Treats a query that updates no rows as successful.

### Delete Rows

Deletes the rows that match the filter, or all rows if no filter is set.

**Optional Parameters**

- **Filter**: Conditions that select the rows to delete.
- **Limit**: Maximum number of rows to delete.
- **Allow this query to delete multiple rows**: Lets the query delete more than one row.
- **Consider query that deletes zero records as success**: Treats a query that deletes no rows as successful.

### Upsert Row

Inserts a row, or updates it if a row with the same primary key already exists.

**Required Parameters**

- **Primary key column(s)**: Columns that identify an existing row.
- **Columns**: Columns and the values to insert or update.

### Bulk Insert

Inserts several rows in one operation.

**Required Parameters**

- **Records to insert**: An array of objects, one per row.

<details id="tj-dropdown">
<summary>**Example Values**</summary>

```json
[
  { "id": 101, "activity_date": "2026-03-11", "category_id": 1, "notes": "Project kickoff meeting" },
  { "id": 102, "activity_date": "2026-03-12", "category_id": 2, "notes": "Client requirement discussion" }
]
```

</details>

### Bulk Update Using Primary Key

Updates several rows in one operation, matching each record to a row by its primary key.

**Required Parameters**

- **Primary key column(s)**: Columns that identify each row.
- **Records to update**: An array of objects with the primary key and the values to update.

<details id="tj-dropdown">
<summary>**Example Values**</summary>

```json
[
  { "id": 101, "category_id": 12, "notes": "Kickoff meeting completed" },
  { "id": 102, "category_id": 13, "notes": "Client requirements finalized" }
]
```

</details>

### Bulk Upsert Using Primary Key

Updates the records whose primary key matches an existing row and inserts the rest as new rows.

**Required Parameters**

- **Table**: Table to upsert into.
- **Primary key column**: Column that identifies each row.
- **Records to upsert**: An array of objects with the primary key and the column values.

<details id="tj-dropdown">
<summary>**Example Values**</summary>

```json
[
  { "id": 101, "activity_date": "2026-03-11", "category_id": 15, "notes": "Updated activity entry" },
  { "id": 104, "activity_date": "2026-03-14", "category_id": 18, "notes": "New activity" }
]
```

</details>

<br/>
---

## Need Help?

- Reach out via our [Slack Community](https://join.slack.com/t/tooljet/shared_invite/zt-2rk4w42t0-ZV_KJcWU9VL1BBEjnSHLCA)
- Or email us at [support@tooljet.com](mailto:support@tooljet.com)
- Found a bug? Please report it via [GitHub Issues](https://github.com/ToolJet/ToolJet/issues)
