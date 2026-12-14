---
id: sql-query-values
title: Dynamic Values in SQL Queries
---

A dynamic value is a JavaScript expression inside double curly braces, `{{ }}`. You can use a dynamic value in a SQL query to add a value from your application, such as a component value or a query result. When you put a dynamic value in quotes, ToolJet escapes it before the query runs, so the value can't change your query.

## Add Values to a Query

Write a dynamic value in the same place, and with the same quotes, as a static value. Put text in single quotes, and write a number without quotes:

```sql
-- Static values
SELECT * FROM orders
WHERE status = 'open'
LIMIT 10

-- Dynamic values
SELECT * FROM orders
WHERE status = '{{components.status.value}}'
LIMIT {{components.pageSize.value}}
```

You don't need to escape quotes in text, so a name such as `O'Brien` works as it is.

To save `NULL` when a field is empty, return `null` from the dynamic value, and don't put quotes around it:

```sql
INSERT INTO orders (amount)
VALUES ({{components.amount.value === "" ? null : components.amount.value}})
```

## Update Queries That Write SQL in Dynamic Values

A dynamic value should hold only data, such as a name or a number. It shouldn't hold SQL, such as SQL keywords (`WHERE`, `ORDER BY` or `LIMIT`), table names, column names or conditions. Check the SQL queries in your applications and workflows, and update each query that uses a dynamic value for any of these. Queries that use dynamic values only for data, or that use SQL parameters, don't need any change.

:::danger
To improve security, writing SQL in a dynamic value is deprecated and will stop working soon. After that, these queries either fail or return wrong results.
:::

The following examples show how to update each type of query. In each example, the **Before** query writes SQL in a dynamic value, and the **After** query is the same query updated so it keeps working.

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
LIMIT {{components.pageSize.value}}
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

If your query turns an empty field into `NULL` with a function such as `NULLIF`, the query works on PostgreSQL and MySQL, but it can fail on other datasources. To make sure it works on every datasource, move the empty check into the dynamic value.

```sql title="Before"
INSERT INTO orders (amount)
VALUES (NULLIF('{{components.amount.value}}', ''))
```

```sql title="After"
INSERT INTO orders (amount)
VALUES ({{components.amount.value === "" ? null : components.amount.value}})
```
