---
id: postgresql
title: PostgreSQL
---

ToolJet has the capability to connect to PostgreSQL databases for data retrieval and modification.

## Establishing a Connection

To establish a connection with the PostgreSQL data source, you can either click on the **+ Add new Data source** button located on the query panel or navigate to the **[Data Sources](/docs/data-sources/overview)** page from the ToolJet dashboard and choose PostgreSQL as the data source.

ToolJet offers following connection types to connect to your PostgreSQL database:

- **[Manual connection](#manual-connection)**
- **[Connection string (encoded)](#connection-string)**
- **[Dynamic Connection](#dynamic-connection)**

### Manual Connection

To connect to PostgreSQL using Manual connection parameters, select **Manual connection** as the connection type and provide the following details:

- **Host**
- **Port**
- **Database**
- **Username**
- **Password**
- **Connection options**: Optional key-value pairs added to the database client configuration.
- **SSL/TLS**: On by default. See [SSL/TLS](#ssltls).
- **SSH tunnel**: See [SSH Tunnelling](#ssh-tunnelling).
- **Allow dynamic connection parameters**: See [Dynamic Connection](#dynamic-connection).

<img style={{marginBottom:'15px'}} className="screenshot-full img-l" src="/img/datasource-reference/postgresql/manual-conn-ux-v5.png" alt="PG connection-manual"/>

### Connection String

To connect to PostgreSQL using a connection string, select **Connection string (encoded)** as the connection type and paste the connection string, such as `postgresql://username:password@host:5432/database?sslmode=require`. ToolJet fills in **Host**, **Port**, **Database**, **Username**, **Password** and **SSL/TLS** from the string. You can still edit these fields, and ToolJet connects using their values. **Connection options**, **SSL/TLS**, **SSH tunnel** and **Allow dynamic connection parameters** work the same way as in a manual connection.

:::info
If your connection string (username, password, database) contains any special characters, you need to URL-encode them.

You can use this tool to encode or decode values: [URL Encoder/Decoder](https://meyerweb.com/eric/tools/dencoder/).

For example, const POSTGRES_URL = `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${encodeURIComponent(database)}`;
:::

<img className="screenshot-full img-l" src="/img/datasource-reference/postgresql/connection-string-encoded.png" alt="PG connection string"/>

<br/><br/>

**Note:** We recommend creating a new PostgreSQL database user to have control over ToolJet's access levels.

:::info
Please make sure the **Host/IP** of the database is accessible from your VPC if you have self-hosted ToolJet. If you are using ToolJet cloud, please **whitelist** our IP.
:::

### SSL/TLS

**SSL/TLS** is on by default for a new PostgreSQL data source. Turn it off if your server doesn't accept SSL connections. When it's on, select the **SSL certificate** type:

- **CA certificate**: Verifies the server certificate against the **CA cert** you provide.
- **Self-signed certificate**: Enter the **Client key**, **Client cert** and **Root cert**.
- **None**: Encrypts the connection without verifying the server certificate.

### SSH Tunnelling

ToolJet now supports SSH tunnelling for the PostgreSQL data source, allowing secure connections to databases hosted inside private networks. This can be used to :

- Access private databases
- Improve security
- Enable encrytped communication
- Avoid firewall rule changes

#### SSH Configuration

To securely connect to a private PostgreSQL database using SSH tunnelling:

1. Enable the **SSH tunnel** toggle in the PostgreSQL data source configuration.
2. Provide the following details:
   - **SSH host** – Server hostname or IP address.
   - **SSH port** – Port number (default: `22`).
   - **SSH username** – Username for the SSH server.
   - **Authentication type** – Choose either:
     - **Private key** – Enter the **SSH private key**, and the **SSH passphrase** if the key is protected by one.
     - **Password** – Enter the **SSH password** for the SSH user.

Once configured, ToolJet establishes a secure SSH connection. All PostgreSQL queries are routed through this encrypted tunnel.

<img style={{marginBottom:'15px'}} className="screenshot-full img-full" src="/img/datasource-reference/mssql/ssh-tunnel.png" alt="SSH tunnelling PostgreSQL connection"/>

## Querying in SQL Mode

1. Create a new query and select the PostgreSQL data source.
2. Select the SQL query mode from the dropdown and enter the query.
3. Click on the **Preview** button to preview the output or Click on the **Run** button to trigger the query.

<img style={{ marginBottom:'15px' }} className="screenshot-full img-full" src="/img/datasource-reference/postgresql/pgs-query-v3.png" alt="PG SQL querying"/>

:::info
To pass dynamic values in a SQL query, see [Dynamic Values in SQL Queries](/docs/app-builder/connecting-with-data-sources/sql-query-values).
:::

### Parameterized Queries

ToolJet offers support for parameterized SQL queries, which enhance security by preventing SQL injection and allow for dynamic query construction. To implement parameterized queries:

1. Use `:parameter_name` as placeholders in your SQL query where you want to insert parameters.
2. In the **Parameters** section below the query editor, add key-value pairs for each parameter.
3. The keys should match the parameter names used in the query (without the colon).
4. The values can be static values or dynamic values using the `{{ }}` notation.

<img className="screenshot-full img-full" src="/img/datasource-reference/postgresql/pgs-param-query.png" alt="Postgresql parameterized SQL queries"/>

#### Example:

```yaml
Query: SELECT * FROM users WHERE username = :username
```

<img style={{marginBottom:'15px'}} className="screenshot-full img-full" src="/img/datasource-reference/postgresql/sql2-v4.png" alt="Postgresql parameterized SQL queries"/>

SQL Parameters: <br/>

- Key: username <br/>
- Value: `{{ components.username.value }}`

### Row Level Security

In ToolJet, you can set up server-side row-level security to restrict access to specific rows based on custom groups or default user roles. Refer to the [Setup Row Level Security](/docs/app-builder/dynamic-access-rule/row-level-security) guide for more information.

### Query Timeout

You can set the timeout duration for SQL queries by adding the `PLUGINS_SQL_DB_STATEMENT_TIMEOUT` variable to the environment configuration file. By default, it is set to 120,000 ms.

### PostgreSQL Dynamic Functions and System Variables

PostgreSQL offers dynamic functions that provide runtime information about the current session, connection, database, and server settings. These can help you write queries that automatically adapt to different environments without hardcoding values.

| Function / Variable  | Description                                                           | Example Output                              |
| -------------------- | --------------------------------------------------------------------- | ------------------------------------------- |
| `current_database()` | Returns the name of the current database                              | `tooljet_db`                                |
| `current_user`       | Returns the name of the current user                                  | `app_user`                                  |
| `session_user`       | Returns the session user (same as `current_user` unless role changes) | `app_user`                                  |
| `version()`          | Returns the PostgreSQL server version                                 | `PostgreSQL 15.3 on x86_64-pc-linux-gnu...` |
| `inet_server_addr()` | Returns the IP address of the server                                  | `192.168.1.10`                              |
| `inet_server_port()` | Returns the server port                                               | `5432`                                      |
| `pg_backend_pid()`   | Returns the process ID of the current backend                         | `56789`                                     |

### Dynamic Connection

ToolJet allows overriding PostgreSQL connection parameters such as host and database directly at **query runtime** when dynamic connection parameters are enabled. This enables a single data source to support multiple environments or tenants without requiring separate configurations.

To use it, turn on **Allow dynamic connection parameters** in the data source configuration. Each PostgreSQL query then shows **Host** and **Database** fields. Leave a field empty to use the value from the data source configuration.

:::caution
In this release, the **Host** and **Database** overrides don't apply when the data source uses **Connection string (encoded)**. Use **Manual connection** if you need them.
:::

<img style={{marginBottom:'15px'}} className="screenshot-full img-full" src="/img/datasource-reference/postgresql/pg-dynamic-conn.png" alt="PG dynamic host"/>

## Querying in GUI Mode

1. Create a new query and select the PostgreSQL data source.
2. Select the GUI mode from the dropdown.
3. Select the operation you want to perform.
4. Select the **Schema**, **Table** and add the **Primary key column** name.
5. Click on the **Preview** button to preview the output or Click on the **Run** button to trigger the query.

### List Rows

Retrieves and displays rows from the selected table based on optional filters, sorting, and limits.

#### Optional Parameters

- **Filter**: Applies conditions to return only rows that match the specified criteria.
- **Sort**: Orders the returned rows based on one or more selected columns.
- **Aggregate**: Performs calculations such as count, sum, or average on selected columns.
- **Group by**: Groups rows that have the same values in specified columns to enable aggregation.
- **Limit**: Restricts the number of rows returned in the result.
- **Offset**: Skips a specified number of rows before starting to return results.

<img style={{marginBottom:'15px'}} className="screenshot-full img-full" src="/img/datasource-reference/postgresql/list-rows-gui.png" alt="List Rows GUI Postgresql"/>

### Create Rows

Inserts a new row into the selected table with the specified column values.

In the editor, ensure to the input the **Columns** in `string` format.

#### Required Parameters

- **Columns**: Specifies the table columns and their corresponding values to be inserted when creating a new row.

<img style={{marginBottom:'15px'}} className="screenshot-full img-full" src="/img/datasource-reference/postgresql/create-rows-gui.png" alt="Create Rows GUI Postgresql"/>

### Update Rows

Modifies existing rows in the table that match the provided filter conditions.

In the editor, ensure to the input the **Columns** in `string` format.

#### Required Parameters

- **Columns**: Specify the columns and their new values that should be updated for the matching rows.

#### Optional Parameters

- **Filter**: Defines conditions to select which rows should be updated.

<img style={{marginBottom:'15px'}} className="screenshot-full img-full" src="/img/datasource-reference/postgresql/update-rows-gui.png" alt="Update Rows GUI Postgresql"/>

### Delete Rows

Removes either all rows from the table or that match the specified filter conditions.

#### Optional Parameters

- **Filter**: Specifies conditions to determine which rows should be deleted from the table.
- **Limit**: Restricts the maximum number of rows that can be deleted in the operation.

<img style={{marginBottom:'15px'}} className="screenshot-full img-full" src="/img/datasource-reference/postgresql/delete-rows-gui.png" alt="Delete Rows GUI Postgresql"/>

### Upsert Rows

Inserts a new row or updates an existing row if a matching primary key already exists. In the editor, ensure to the input the **Columns** in `string` format.

#### Required Parameters

- **Primary Key column(s)**: Specifies the column(s) used to identify whether a row already exists for updating or if a new row should be inserted.
- **Columns**: Defines the column–value pairs that will be inserted or updated in the row.

<img style={{marginBottom:'15px'}} className="screenshot-full img-full" src="/img/datasource-reference/postgresql/upsert-rows-gui.png" alt="Upsert Rows GUI Postgresql"/>

### Bulk Insert

Inserts multiple rows into the table in a single operation using an array of records.

#### Required Parameters

- **Records to Insert**: An array of objects representing multiple rows to be inserted into the selected table in a single operation.

<details id="tj-dropdown">
<summary>**Example Values**</summary>
```json
[
  {
    "id": 101,
    "activity_date": "2026-03-11",
    "category_id": 1,
    "notes": "Project kickoff meeting"
  },
  {
    "id": 102,
    "activity_date": "2026-03-12",
    "category_id": 2,
    "notes": "Client requirement discussion"
  },
  {
    "id": 103,
    "activity_date": "2026-03-13",
    "category_id": 3,
    "notes": "Design review session"
  }
]
```

</details>

<img style={{marginBottom:'15px'}} className="screenshot-full img-full" src="/img/datasource-reference/postgresql/bulk-insert-gui.png" alt="Bulk Insert GUI Postgresql"/>

### Bulk Update using Primary Key

Updates multiple rows at once by matching each record with its corresponding primary key.

#### Required Parameters

- **Primary Key columns**: Specifies the column(s) used to uniquely identify the rows that should be updated.
- **Records to Update**: An array of objects containing the primary key and the column values to be updated for each row.

<details id="tj-dropdown">
<summary>**Example Values**</summary>
```json
[
  {
    "id": 101,
    "category_id": 12,
    "notes": "Updated: kickoff meeting completed"
  },
  {
    "id": 102,
    "category_id": 13,
    "notes": "Updated: client requirements finalized"
  }
]
```

</details>

<img style={{marginBottom:'15px'}} className="screenshot-full img-full" src="/img/datasource-reference/postgresql/bulk-update-gui.png" alt="Bulk Update using GUI Postgresql"/>

### Bulk Upsert using Primary Key

Inserts new rows or updates existing rows in bulk based on matching primary key values.

#### Required Parameters

- **Primary Key columns**: Specifies the column(s) used to determine whether a row already exists for updating or if a new row should be inserted.
- **Records to Update**: An array of objects containing primary key values and column data that will be inserted as new rows or used to update existing rows.

This basically means If the row exists then update, if not do insert.

<details id="tj-dropdown">
<summary>**Example Values**</summary>
```json
[
  {
    "id": 101,
    "activity_date": "2026-03-11",
    "category_id": 15,
    "notes": "Updated activity entry"
  },
  {
    "id": 104,
    "activity_date": "2026-03-14",
    "category_id": 18,
    "notes": "New activity created via upsert"
  }
]
```

</details>

<img style={{marginBottom:'15px'}} className="screenshot-full img-full" src="/img/datasource-reference/postgresql/bulk-upsert-gui.png" alt="Bulk Upsert using GUI Postgresql"/>

:::tip

- You can apply transformations to the query results. Refer to our transformations documentation for more details: **[Transformation Tutorial](/docs/app-builder/custom-code/transform-data)**
- Check out this how-to guide on **[bulk updating multiple rows](/docs/widgets/table/bulk-row-operations#bulk-update-rows)** from a table component.
  :::
