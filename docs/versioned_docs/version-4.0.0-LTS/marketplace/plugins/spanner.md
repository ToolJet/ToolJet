---
id: marketplace-plugin-spanner
title: Google Cloud Spanner
---

Integrating Google Cloud Spanner with ToolJet allows you to connect your Spanner databases and interact with them directly from your application. You can run SQL queries, fetch data, and perform write operations on your Cloud Spanner instances.

:::info NOTE
Before following this guide, it is assumed that you have already completed the process of [Using Marketplace plugins](/docs/marketplace/marketplace-overview#configuring-plugins).
:::

## Connection

You will need the **Private key** and **Instance id** to connect with the Google Cloud Spanner.

<img className="screenshot-full img-full" src="/img/marketplace/plugins/spanner/connection.png" alt="Cloud Spanner Configuration" />

## Supported SQL Dialects 

:::info
To pass dynamic values in a SQL query, see [Dynamic Values in SQL Queries](/docs/app-builder/connecting-with-data-sources/sql-query-values).
:::

### Google Standard SQL

Use this to access Spanner’s native features and leverage its full scalability and consistency capabilities.

**Parameters**
- **Database ID**: Identifier of the Spanner database to connect and execute queries against.
- **SQL Query**: The SQL statement to be executed on the selected Spanner database.
- **Query mode**: How ToolJet runs the statement. **Read-only (SELECT)** (default) returns the matching rows. **Write (INSERT, UPDATE, DELETE)** runs the statement in a read-write transaction and returns the number of affected rows. **Schema changes (CREATE, ALTER, DROP)** applies the statement as a schema update.
- **SQL Parameters**: Key-value pairs used to safely pass dynamic values into the SQL query.
- **Types**: Data types assigned to each SQL parameter to ensure correct query execution.
- **Options**: Additional settings to customize query behavior.

```sql
INSERT INTO employees (employee_id, first_name, last_name, email) 
VALUES (2, 'Jane', 'Smith', 'jane.smith@example.com');
```

<img className="screenshot-full img-full" src="/img/marketplace/plugins/spanner/gs-sql-query.png" alt="Spanner google sql query " />

### PostgreSQL

Use this to access Spanner with PostgreSQL-compatible syntax and tooling, ideal for migrating existing PostgreSQL workloads.

**Parameters**
- **Database ID**: Identifier of the Spanner database to connect and execute queries against.
- **SQL Query**: The SQL statement to be executed on the selected Spanner database.
- **Query mode**: How ToolJet runs the statement. **Read-only (SELECT)** (default) returns the matching rows. **Write (INSERT, UPDATE, DELETE)** runs the statement in a read-write transaction and returns the number of affected rows. **Schema changes (CREATE, ALTER, DROP)** applies the statement as a schema update.
- **SQL Parameters**: Key-value pairs used to safely pass dynamic values into the SQL query.
- **Types**: Data types assigned to each SQL parameter to ensure correct query execution.
- **Options**: Additional settings to customize query behavior.

<img className="screenshot-full img-full" src="/img/marketplace/plugins/spanner/postgre-sql-query.png" alt="Spanner postgresql " />
