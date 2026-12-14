---
id: sql-query-values
title: Dynamic Values in SQL Queries
---

A dynamic value is a JavaScript expression inside double curly braces, `{{ }}`. You can use a dynamic value in a SQL query to add a value from your application, such as a component value or a query result. When you put a dynamic value in quotes, ToolJet escapes it before the query runs, so the value can't change your query.

## Add Values to a Query

How you write a dynamic value depends on the type of value you add.

### Text

When you add text, put it in single quotes. You don't need to escape quotes in the text, so a name such as `O'Brien` works as it is.

```sql
SELECT * FROM orders
WHERE status = '{{components.status.value}}'
```

When you search with `LIKE`, put the `%` wildcards inside the quotes:

```sql
SELECT * FROM orders
WHERE customer_name LIKE '%{{components.search.value}}%'
```

### Numbers

You can write a number without quotes:

```sql
SELECT * FROM orders
LIMIT {{components.pageSize.value}}
```

### Empty Values

If a field can be empty and you want to save `NULL` in its place, return `null` from the dynamic value when the field is empty. Write it without quotes:

```sql
INSERT INTO orders (amount)
VALUES ({{components.amount.value === "" ? null : components.amount.value}})
```

## Update Queries That Write SQL in Dynamic Values

A dynamic value holds data, not SQL. If you use a dynamic value for a table name, a column name, a condition or other SQL, update your query as shown in this section.

:::danger
SQL that you write in a dynamic value is deprecated and will stop working soon. An `ORDER BY` column or an `IN` list in a dynamic value will return wrong results. Update your queries as shown below.
:::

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

Write the SQL in your query, and use a dynamic value only for the data.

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
This example uses PostgreSQL syntax. If you use another datasource, see the parameterized queries section in your datasource's documentation.
:::

```sql title="Before"
SELECT * FROM orders
WHERE status IN (
  {{components.statuses.values.map(s => "'" + s + "'").join(",")}}
)
```

```sql title="After"
SELECT * FROM orders
WHERE status = ANY(:statuses)x
```

Under **SQL Parameters**, add a parameter with the key `statuses` and the value `{{components.statuses.values}}`.

### Empty Values in Functions

If your query turns an empty field into `NULL` with a function such as `NULLIF`, move the empty check into the dynamic value.

```sql title="Before"
INSERT INTO orders (amount)
VALUES (NULLIF('{{components.amount.value}}', ''))
```

```sql title="After"
INSERT INTO orders (amount)
VALUES ({{components.amount.value === "" ? null : components.amount.value}})
```
