---
id: marketplace-plugin-grades
title: Grades.com
---

ToolJet can connect to Grades.com to read a business's reviews from Google and other review sites, see review totals, draft replies and send review requests.

:::info
**NOTE:** **Before following this guide, it is assumed that you have already completed the process of [Using Marketplace plugins](/docs/marketplace/marketplace-overview#using-marketplace-plugins)**.
:::

## Connection

- Create an API key in Grades.com at [my.grades.com/connect](https://my.grades.com/connect).
- Click **+ Add new data source** on the query panel, or open the **[Data Sources](/docs/data-sources/overview)** page from the ToolJet dashboard, and choose **Grades.com**.
- Paste the key in **API key**. It is stored encrypted.
- Click **Test connection**. It lists your businesses and changes nothing.

## Querying Grades.com

Click the **+ Add** button in the [query manager](/docs/app-builder/query-panel/#query-manager), select the Grades.com data source and choose an operation. Run **List businesses** first: every other operation needs a **Business ID** from it.

:::info
Query results can be transformed using transformations. Read our [transformations documentation](/docs/tutorial/transformations).
:::

## Supported Operations

| Operation | What it returns | Fields |
| --------- | --------------- | ------ |
| List businesses | `businesses` (id, name, location, city, website), `count` | None |
| Search reviews | `reviews`, `count`, `next_cursor` | Business ID, search text, reply status, lowest and highest rating, published from and to, limit (1 to 100), cursor |
| Review summary | `total`, `average_rating`, `unanswered`, `by_rating`, `by_platform` | Business ID, from and to (at most 366 days) |
| Draft a reply | `draft`, `needs_review`, `remaining_this_month` | Business ID, review ID, instructions |
| Send a review request | `request_id`, `status`, `existing`, `note` | Business ID, customer email, customer name, reference, wait (minutes) |

To get the next page of reviews, pass the `next_cursor` of the previous run in **Cursor**. An empty `next_cursor` means there are no more reviews.

**Draft a reply** only returns text: nothing is saved or posted.

**Send a review request** sends a real email to the customer. Ask every customer the same way: never pick only happy customers and never offer anything in return for a review. Sending the same **Reference** again does not send a second email.
