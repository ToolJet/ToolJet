---
id: marketplace-plugin-foxapis
title: FoxAPIs
---

# FoxAPIs

ToolJet connects to FoxAPIs for verified, sourced answers, every claim cited: private raises (SEC Form D), layoff notices, executive changes, company search and US federal contract awards. Each row carries its source link.

:::info
**NOTE:** **Before following this guide, it is assumed that you have already completed the process of [Using Marketplace plugins](/docs/marketplace/marketplace-overview#using-marketplace-plugins)**.
:::

## Connection

- Get a FoxAPIs key at [foxapis.com/trial](https://foxapis.com/trial?ref=tooljet). Pricing is at [foxapis.com/pricing](https://foxapis.com/pricing?ref=tooljet).
- Establish a connection by clicking `+Add new Data source` on the query panel or by opening the [Data Sources](/docs/data-sources/overview/) page from the ToolJet dashboard.
- Enter your FoxAPIs key. It is stored encrypted.
- Click **Test Connection** to check the key. The check asks for a company name that matches nothing, so it is not charged.

## Querying FoxAPIs

Click the **+Add** button in the [query manager](/docs/app-builder/query-panel/#query-manager), select the FoxAPIs data source and choose an operation.

:::info
Query results can be transformed using transformations. Read our [transformations documentation](/docs/tutorial/transformations).
:::

## Supported Operations

| Operation | What it returns | Fields |
| --------- | --------------- | ------ |
| List private raises (SEC Form D) | `rows`, `has_more`, `next_cursor` | State, industry, smallest and largest amount, filed from and to, rows to return, after cursor |
| List layoff notices | `rows`, `has_more`, `next_cursor` | State, company, from and to date, smallest headcount, rows to return, after cursor |
| Executive changes | `records` (8-K Item 5.02 filings) | Company, SEC CIK number, filed from, page, rows per page |
| Search companies | a list of companies | Company name (required), rows per page |
| Contract awards | `records` (US federal awards) | Company (required), page, rows per page |

### Only new rows

For the two list operations, store `next_cursor` from the last run that returned rows (for example in a ToolJet variable or a database row) and pass it in **After cursor** on the next run. A run that finds nothing returns no rows and is not charged.
