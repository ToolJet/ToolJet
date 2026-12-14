---
id: multilingual-app
title: Build a Multilingual App
description: Learn how to build a multilingual app in ToolJet. Store translations in ToolJet Database, fetch the selected language with a query and bind text, Table columns, Chart labels and alerts to a variable, with an English fallback.
keywords: [ToolJet multilingual app, ToolJet localization, ToolJet i18n, language switcher, translations, ToolJet Database, variables]
---

This guide shows how to build an app that switches its text between languages. The translations are stored in a [ToolJet Database](/docs/tooljet-db/tooljet-database) table. A language Dropdown fetches only the selected language and stores it in a variable that the components read.

The guide uses English and French. You can follow the same steps for any number of languages.

The finished orders dashboard shows English by default:

<img className="screenshot-full img-l" src="/img/app-builder/events/multilingual-app/dashboard-en.png" alt="An orders dashboard in English with KPIs, a Table of recent orders and a Chart of orders by status." style={{ display: 'block', marginTop: '15px', marginBottom: '15px' }} />

When the user selects **Français**, the labels, Table columns, status values and Chart labels change to French:

<img className="screenshot-full img-l" src="/img/app-builder/events/multilingual-app/dashboard-fr.png" alt="The same orders dashboard with its labels, Table columns, status values and Chart labels in French." style={{ display: 'block', marginTop: '15px', marginBottom: '15px' }} />

## Prerequisites

- An app with the screens you want to translate. This guide uses an orders dashboard with these components:
  - **Text** components for the title, the subtitle and the section headings.
  - Three **Statistics** components for Revenue, Orders and Average order value.
  - A **Table** of recent orders, loaded by a query named `get_orders`.
  - A **Chart** of orders by status.
  - A **Refresh** button that runs `get_orders` and shows an alert.
- Access to [ToolJet Database](/docs/tooljet-db/tooljet-database) in the development environment.

## Steps

### 1. Store the Translations in ToolJet Database

Each row of the table holds one language. The `strings` column maps each English text to its translation. Each key is the English text, so the same key works in every row.

1. Open **ToolJet Database** and click **Create new table**.
2. Name the table `app_translations`.
3. Add a `language` column of type **varchar**.
4. Add a `strings` column of type **jsonb**, and click **Create**.
5. Add a row with `en` in `language` and this value in `strings`:

```json
{
  "Orders overview": "Orders overview",
  "Recent orders and revenue": "Recent orders and revenue",
  "Language": "Language",
  "Refresh": "Refresh",
  "Revenue": "Revenue",
  "Orders": "Orders",
  "Average order value": "Average order value",
  "Recent orders": "Recent orders",
  "Order ID": "Order ID",
  "Customer": "Customer",
  "Date": "Date",
  "Amount": "Amount",
  "Status": "Status",
  "Delivered": "Delivered",
  "Shipped": "Shipped",
  "Processing": "Processing",
  "Cancelled": "Cancelled",
  "Orders by status": "Orders by status",
  "Orders refreshed": "Orders refreshed"
}
```

6. Add a row with `fr` in `language` and this value in `strings`:

```json
{
  "Orders overview": "Aperçu des commandes",
  "Recent orders and revenue": "Commandes récentes et chiffre d'affaires",
  "Language": "Langue",
  "Refresh": "Actualiser",
  "Revenue": "Chiffre d'affaires",
  "Orders": "Commandes",
  "Average order value": "Panier moyen",
  "Recent orders": "Commandes récentes",
  "Order ID": "N° de commande",
  "Customer": "Client",
  "Date": "Date",
  "Amount": "Montant",
  "Status": "Statut",
  "Delivered": "Livrée",
  "Shipped": "Expédiée",
  "Processing": "En cours",
  "Cancelled": "Annulée",
  "Orders by status": "Commandes par statut",
  "Orders refreshed": "Commandes actualisées"
}
```

<img className="screenshot-full img-full" src="/img/app-builder/events/multilingual-app/table.png" alt="The app_translations table in ToolJet Database with an en row and an fr row." style={{ display: 'block', marginTop: '15px', marginBottom: '15px' }} />

To change a translation later, edit the `strings` value in the table. You don't need to release the app again.

### 2. Add a Language Dropdown

1. Drag a **Dropdown** component onto the canvas and rename it to `langDropdown`.
2. Under **Options**, change the first option's label to `English` and its value to `en`.
3. Change the second option's label to `Français` and its value to `fr`.
4. Delete the other options.
5. Turn on **Make this default option** for `English`.

### 3. Fetch the Selected Language

1. Add a **ToolJet Database** query and rename it to `get_translations`.
2. Set **Table name** to `app_translations` and **Operations** to **List rows**.
3. Under **Filter**, click **Add Condition**.
4. Set the column to `language`, the operator to **equals** and the value to `{{components.langDropdown.value}}`.
5. Set **Limit** to `1`.

<img className="screenshot-full img-m" src="/img/app-builder/events/multilingual-app/query.png" alt="The get_translations query with the app_translations table, the List rows operation and a language equals filter." style={{ display: 'block', marginTop: '15px', marginBottom: '15px' }} />

6. Open the **Settings** tab and turn on **Run this query on application load**.

The query returns one row: the row for the language that is selected in the Dropdown.

### 4. Store the Text in a Variable

1. In the **Settings** tab of `get_translations`, click **New event handler** under **Events**.
2. Set **Event name** to `Store translations`.
3. Set **Event** to **Query Success** and **Action** to **Set variable**.
4. Set **Key** to `t`.
5. Set **Value** to `{{queries.get_translations.data[0].strings}}`.

<img className="screenshot-full img-s" src="/img/app-builder/events/multilingual-app/set-variable.png" alt="A Query Success event handler with the Set variable action, the key t and the strings value of the first row." style={{ display: 'block', marginTop: '15px', marginBottom: '15px' }} />

Each time the query runs, `variables.t` holds the text for the selected language.

### 5. Run the Query When the Language Changes

1. Select `langDropdown` and click **New event handler** under **Events**.
2. Select **On select**.
3. Set **Event name** to `Load language`.
4. Set **Action** to **Run query** and **Query** to `get_translations`.

<img className="screenshot-full img-s" src="/img/app-builder/events/multilingual-app/dropdown-event.png" alt="An On select event handler on the Dropdown with the Run query action and the get_translations query." style={{ display: 'block', marginTop: '15px', marginBottom: '15px' }} />

### 6. Bind the Text and Labels

Each text in the app reads its translation from `variables.t`. The text after `??` is the English fallback. It shows if a key is missing from the table.

1. Select the Revenue **Statistics** component.
2. Under **Primary value**, set **Label** to:

```js
{{variables.t?.["Revenue"] ?? "Revenue"}}
```

<img className="screenshot-full img-s" src="/img/app-builder/events/multilingual-app/bind-label.png" alt="The Label of a Statistics component bound to the t variable with an English fallback." style={{ display: 'block', marginTop: '15px', marginBottom: '15px' }} />

3. Repeat for every text in the app. Change both the key and the fallback to the English text:

| Component | Property | Value |
|:----------|:---------|:------|
| Title **Text** | **Text** | `{{variables.t?.["Orders overview"] ?? "Orders overview"}}` |
| Subtitle **Text** | **Text** | `{{variables.t?.["Recent orders and revenue"] ?? "Recent orders and revenue"}}` |
| `langDropdown` | **Label** | `{{variables.t?.["Language"] ?? "Language"}}` |
| Refresh **Button** | **Label** | `{{variables.t?.["Refresh"] ?? "Refresh"}}` |
| Orders **Statistics** | **Label** | `{{variables.t?.["Orders"] ?? "Orders"}}` |
| Average order value **Statistics** | **Label** | `{{variables.t?.["Average order value"] ?? "Average order value"}}` |
| Table heading **Text** | **Text** | `{{variables.t?.["Recent orders"] ?? "Recent orders"}}` |
| Chart heading **Text** | **Text** | `{{variables.t?.["Orders by status"] ?? "Orders by status"}}` |

### 7. Translate the Table Columns

A Table column has two places to translate: its header and its values. Translate the values only when they come from a fixed list, such as order statuses.

1. Select the orders **Table** and click the `status` column under **Columns**.
2. Set **Column name** to `{{variables.t?.["Status"] ?? "Status"}}`.
3. Set **Transformation** to `{{variables.t?.[cellValue] ?? cellValue}}`.

<img className="screenshot-full img-s" src="/img/app-builder/events/multilingual-app/table-column.png" alt="The Edit Column panel of the status column with a translated Column name and a Transformation that translates each cell value." style={{ display: 'block', marginTop: '15px', marginBottom: '15px' }} />

`cellValue` is the value of each cell, for example `Delivered`. The transformation shows its translation, or the original value if no translation exists.

4. Set **Column name** for the other columns in the same way:

| Column key | Column name |
|:-----------|:------------|
| `order_number` | `{{variables.t?.["Order ID"] ?? "Order ID"}}` |
| `customer` | `{{variables.t?.["Customer"] ?? "Customer"}}` |
| `order_date` | `{{variables.t?.["Date"] ?? "Date"}}` |
| `amount` | `{{variables.t?.["Amount"] ?? "Amount"}}` |

### 8. Translate the Chart Labels and the Alert

The Chart builds its labels in the **Data** property, so translate each label there.

1. Select the **Chart** component.
2. Set **Data** to:

```js
{{["Delivered", "Shipped", "Processing", "Cancelled"].map(status => ({
  x: variables.t?.[status] ?? status,
  y: (queries.get_orders.data ?? []).filter(order => order.status === status).length
}))}}
```

Each bar counts the orders with one status. The `x` label is the translated status.

3. Select the Refresh **Button** and open the **On click** event handler that shows the alert.
4. Set **Message** to `{{variables.t?.["Orders refreshed"] ?? "Orders refreshed"}}`.

## Verification

1. Click **Preview**. The app shows the English text.
2. Select **Français** in the Dropdown. Check that these change to French:
   - The title, subtitle, section headings, Dropdown label and button text.
   - The KPI labels.
   - The Table column headers and status values.
   - The Chart labels.
3. Click **Actualiser**. The alert shows **Commandes actualisées**.
4. Select **English**. The text changes back to English.

## Next Steps

- To add a language:
  1. Add a row to `app_translations` with the language code in `language` and the translated text in `strings`.
  2. Add an option to `langDropdown` with the same language code as its value.
- Learn more about [variables](/docs/app-builder/events/use-case/variables) and [event handlers](/docs/app-builder/events/event-triggers).
- Learn how to [query ToolJet Database](/docs/tooljet-db/querying-tooljet-db).

## Need Help?

- Reach out via our [Slack Community](https://join.slack.com/t/tooljet/shared_invite/zt-2rk4w42t0-ZV_KJcWU9VL1BBEjnSHLCA)
- Or email us at [support@tooljet.com](mailto:support@tooljet.com)
- Found a bug? Please report it via [GitHub Issues](https://github.com/ToolJet/ToolJet/issues)
