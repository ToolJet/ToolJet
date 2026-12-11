---
id: multilingual-app
title: Build a Multilingual App
description: Learn how to build a multilingual app in ToolJet. Store translations in ToolJet Database, fetch the selected language with a query and bind components to a variable, with an English fallback.
keywords: [ToolJet multilingual app, ToolJet localization, ToolJet i18n, language switcher, translations, ToolJet Database, variables]
---

This guide shows how to build an app that switches its text between English and French. The translations are stored in a [ToolJet Database](/docs/tooljet-db/tooljet-database) table. A language Dropdown fetches only the selected language and stores it in a variable that the components read.

The finished app shows English by default:

<img className="screenshot-full img-l" src="/img/app-builder/events/multilingual-app/result-en.png" alt="An orders dashboard with the title, subtitle, Language label and KPI labels in English." style={{ display: 'block', marginTop: '15px', marginBottom: '15px' }} />

When the user selects **Français**, every label changes to French:

<img className="screenshot-full img-l" src="/img/app-builder/events/multilingual-app/result-fr.png" alt="The same orders dashboard with the title, subtitle, Language label and KPI labels in French." style={{ display: 'block', marginTop: '15px', marginBottom: '15px' }} />

## Prerequisites

- An app with the components you want to translate. This guide uses two **Text** components and two **Statistics** components.
- Access to [ToolJet Database](/docs/tooljet-db/tooljet-database) in the development environment.

## Steps

### 1. Store the Translations in ToolJet Database

Each row of the table holds one language. The `strings` column maps each English text to its translation.

1. Open **ToolJet Database** and click **Create new table**.
2. Name the table `app_translations`.
3. Add a `language` column of type **varchar**.
4. Add a `strings` column of type **jsonb**, and click **Create**.
5. Add a row with `en` in `language` and this value in `strings`:

```json
{"Orders overview": "Orders overview", "Last 30 days": "Last 30 days", "Language": "Language", "Revenue": "Revenue", "Orders": "Orders"}
```

6. Add a row with `fr` in `language` and this value in `strings`:

```json
{"Orders overview": "Aperçu des commandes", "Last 30 days": "30 derniers jours", "Language": "Langue", "Revenue": "Chiffre d'affaires", "Orders": "Commandes"}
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

### 6. Bind the Components to the Variable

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
| Subtitle **Text** | **Text** | `{{variables.t?.["Last 30 days"] ?? "Last 30 days"}}` |
| `langDropdown` | **Label** | `{{variables.t?.["Language"] ?? "Language"}}` |
| Orders **Statistics** | **Label** | `{{variables.t?.["Orders"] ?? "Orders"}}` |

Each binding shows the translation for the selected language. If the translation is missing, the binding shows the English text after `??`.

## Verification

1. Click **Preview**. The app shows the English text.
2. Select **Français** in the Dropdown. The title, subtitle, Dropdown label and KPI labels change to French.
3. Select **English**. The text changes back to English.

## Next Steps

- To add a language, add a row to `app_translations` and an option to `langDropdown`.
- Learn more about [variables](/docs/app-builder/events/use-case/variables) and [event handlers](/docs/app-builder/events/event-triggers).
- Learn how to [query ToolJet Database](/docs/tooljet-db/querying-tooljet-db).

## Need Help?

- Reach out via our [Slack Community](https://join.slack.com/t/tooljet/shared_invite/zt-2rk4w42t0-ZV_KJcWU9VL1BBEjnSHLCA)
- Or email us at [support@tooljet.com](mailto:support@tooljet.com)
- Found a bug? Please report it via [GitHub Issues](https://github.com/ToolJet/ToolJet/issues)
