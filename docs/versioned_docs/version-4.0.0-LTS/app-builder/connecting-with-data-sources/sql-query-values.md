---
id: sql-query-values
title: Dynamic Values in SQL Queries
---

A dynamic value is a JavaScript expression inside double curly braces, `{{ }}`. You can use a dynamic value in a SQL query to add a value from your application, such as a component value or a query result. When you put a dynamic value in quotes, ToolJet escapes it before the query runs, so the value can't change your query.

This page applies to ToolJet v4.0.13-LTS and later, and to SQL queries on the following datasources:

- PostgreSQL, MySQL, MariaDB, SQL Server, Oracle and IBM Db2
- Snowflake, BigQuery, Databricks, Athena, SAP HANA, ClickHouse and Amazon Redshift
- Cosmos DB, Couchbase, Google Cloud Spanner and Supabase

It doesn't apply to SQL mode in ToolJet Database or to other SQL-like plugins, such as PrestoDB.

## Add Values to a Query

Write a dynamic value in the same place, and with the same quotes, as a static value. Put text in single quotes. Write a number without quotes only when the value is a number, for example from a Number Input, or wrap it in `Number()`. A value outside quotes is not escaped, so if it comes from a text input, whatever the user types becomes part of the query.

```sql
-- Static values
SELECT * FROM orders
WHERE status = 'open'
LIMIT 10

-- Dynamic values
SELECT * FROM orders
WHERE status = '{{components.status.value}}'
LIMIT {{Number(components.pageSize.value)}}
```

You don't need to escape quotes in text, so a name such as `O'Brien` works as it is.

To save `NULL` when a field is empty, return `null` from the dynamic value, and don't put quotes around it:

```sql
INSERT INTO orders (amount)
VALUES ({{components.amount.value === "" ? null : components.amount.value}})
```

## Update Queries That Write SQL in Dynamic Values

A dynamic value should hold only data, such as a name or a number. It shouldn't hold SQL, such as SQL keywords (`WHERE`, `ORDER BY` or `LIMIT`), table names, column names or conditions. Check the SQL queries in your applications and workflows, and update each query that uses a dynamic value for any of these. Queries that use dynamic values only for data, or that use SQL parameters, don't need any change.

:::caution
A dynamic value outside quotes is not escaped, so a value typed by a user can change the query. Queries that write SQL in a dynamic value still run, but we recommend updating them.
:::

The following examples show how to update each type of query. In each example, the **Before** query writes SQL in a dynamic value, and the **After** query is the same query updated so that the dynamic value holds only data.

### Escaped Quotes

ToolJet escapes the quotes in your values, so you don't need to. If your query uses `replaceAll("'", "''")`, remove the `replaceAll()` call.

```sql title="Before"
INSERT INTO customers (name)
VALUES ('{{components.name.value.replaceAll("'", "''")}}')
```

```sql title="After"
INSERT INTO customers (name)
VALUES ('{{components.name.value}}')
```

### Table and Column Names

Write the table or column name in your query. If your application switches between tables or sort columns, create one query for each option and run the one you need.

```sql title="Before"
SELECT * FROM {{components.tableName.value}}

SELECT * FROM orders
ORDER BY {{components.sortColumn.value}}
```

```sql title="After"
SELECT * FROM orders

SELECT * FROM orders
ORDER BY created_at
```

### Conditions and Other SQL

Write the SQL in your query, and use a dynamic value only for the data. If a component holds a whole condition, such as `status = 'open'`, change the component so that it holds only the value, such as `open`.

```sql title="Before"
SELECT * FROM orders
WHERE {{components.filter.value}}

SELECT * FROM orders
{{"LIMIT " + components.pageSize.value}}
```

```sql title="After"
SELECT * FROM orders
WHERE status = '{{components.filter.value}}'

SELECT * FROM orders
LIMIT {{Number(components.pageSize.value)}}
```

### SQL Inside a Quoted Value

If a query returns no rows after upgrading, check for this. When a dynamic value in quotes holds SQL, ToolJet escapes the value, so the SQL stays text. The query runs without an error but returns no rows. Write the SQL in your query, and use a separate dynamic value for each piece of data.

```sql title="Before"
SELECT * FROM orders
WHERE created_at BETWEEN '{{components.range.value}}'
-- range = 2024-01-01' AND '2024-12-31
```

```sql title="After"
SELECT * FROM orders
WHERE created_at BETWEEN '{{components.from.value}}' AND '{{components.to.value}}'
```

### Lists

When you use a list, pass it as a SQL parameter, not as SQL text in a dynamic value.

:::info
This example uses PostgreSQL syntax. On MySQL, use `WHERE status IN (:statuses)`. If you use another datasource, see the parameterized queries section in your datasource's documentation.
:::

```sql title="Before"
SELECT * FROM orders
WHERE status IN (
  {{components.statuses.values.map(s => "'" + s + "'").join(",")}}
)
```

```sql title="After"
SELECT * FROM orders
WHERE status = ANY(:statuses)
```

Under **SQL Parameters**, add a parameter with the key `statuses` and the value `{{components.statuses.values}}`.

### Empty Values in Functions

A function such as `NULLIF` around a quoted value keeps working. Moving the empty check into the dynamic value is simpler and saves a real `NULL`.

```sql title="Before"
INSERT INTO orders (amount)
VALUES (NULLIF('{{components.amount.value}}', ''))
```

```sql title="After"
INSERT INTO orders (amount)
VALUES ({{components.amount.value === "" ? null : components.amount.value}})
```
