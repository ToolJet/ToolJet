---
id: access-user-metadata
title: Show Region-Specific Data Using User Metadata
---

This guide shows how to use [user metadata](/docs/user-management/onboard-users/user-metadata) to change what an application shows to each user. You build a sales dashboard from one application. Users in the `US` region see US sales, and users in the `EU` region see EU sales.

## Prerequisites

- A workspace admin role, to edit user metadata.
- Two or more users in the workspace to test with.

## Steps

### 1. Add Metadata to Users

- Go to **Workspace settings** > **Users**.

- Click the kebab menu (three dots) next to a user and select **Edit user details**.

    <img className="screenshot-full img-s" style={{ display: 'block', marginTop: '15px', marginBottom: '15px' }} src="/img/app-builder/access-user-metadata/edit-user-details.png" alt="Edit user details option in the Users list" />

- Under **User metadata**, click **+ Add more**.

- Enter `region` as the key and `US` as the value.

    <img className="screenshot-full img-m" style={{ display: 'block', marginTop: '15px', marginBottom: '15px' }} src="/img/user-management/profile-management/metadata.png" alt="Adding region metadata to a user" />

- Click **Update**.

- Repeat the steps for another user, with `EU` as the value.

### 2. Create a Query That Filters by Region

- Create a new application named **Regional Sales Dashboard**.

- In the query panel, click **+ Add** and select **[Run JavaScript code](/docs/data-sources/run-js)**.

- Rename the RunJS query to **getRegionalSales**.

- Enter the following code. The sample data stands in for your own datasource.

```js
const sales = [
  { id: 1, region: 'US', product: 'Laptop', revenue: 1800 },
  { id: 2, region: 'US', product: 'Monitor', revenue: 600 },
  { id: 3, region: 'EU', product: 'Laptop', revenue: 1500 },
  { id: 4, region: 'EU', product: 'Monitor', revenue: 450 },
];

const region = globals.currentUser.metadata?.region;

return sales.filter((row) => row.region === region);
```

`globals.currentUser.metadata` holds the metadata of the logged-in user. Use `?.` so the query still runs for users without metadata.

- In the query's **Settings** tab, enable **Run this query on application load**.

- Click **Preview**. For a user in the `US` region, the query returns only the US rows.

<img className="screenshot-full img-l" style={{ display: 'block', marginTop: '15px', marginBottom: '15px' }} src="/img/app-builder/access-user-metadata/query.png" alt="Query returning the US rows" />

### 3. Display the Data

- Add a **[Text](/docs/component-reference/rocket/text)** component to the canvas and rename it to **salesTitle**.

- Set its **Text** property to:

```js
{{(globals.currentUser.metadata?.region ?? 'Your region') + ' Sales Dashboard'}}
```

<img className="screenshot-full img-s" style={{ display: 'block', marginTop: '15px', marginBottom: '15px' }} src="/img/app-builder/access-user-metadata/title-binding.png" alt="Text component showing the region in the title" />

- Add a **[Data Table](/docs/component-reference/rocket/data-table)** component and rename it to **salesTable**.

- Set its **Data** property to:

```js
{{queries.getRegionalSales.data}}
```

### 4. Show Content for One Region

- Add another **Text** component and rename it to **usNotice**.

- Set its **Text** property to `US team: contact the Americas sales desk.`

- Under **Additional actions**, click **fx** next to **Visibility** and enter:

```js
{{globals.currentUser.metadata?.region === 'US'}}
```

<img className="screenshot-full img-s" style={{ display: 'block', marginTop: '15px', marginBottom: '15px' }} src="/img/app-builder/access-user-metadata/notice-visibility.png" alt="Visibility of the notice set by region" />

## Verification

Click **Preview**. A user in the `US` region sees the US title, the US rows, and the US notice.

<img className="screenshot-full img-l" style={{ display: 'block', marginTop: '15px', marginBottom: '15px' }} src="/img/app-builder/access-user-metadata/preview-us.png" alt="Dashboard for a user in the US region" />

A user in the `EU` region sees the EU title and rows, without the US notice.

<img className="screenshot-full img-l" style={{ display: 'block', marginTop: '15px', marginBottom: '15px' }} src="/img/app-builder/access-user-metadata/preview-eu.png" alt="Dashboard for a user in the EU region" />

Metadata is loaded when the application opens. After you change a user's metadata, reload the application to see the change.

## Next Steps

- To restrict the data a user can access, use **[Server-Side Variables](/docs/app-builder/dynamic-access-rule/server-side-variables)** in your queries. A RunJS query filters data in the browser, so it only changes what users see.
- To filter rows in the database for each user, see **[Row Level Security](/docs/app-builder/dynamic-access-rule/row-level-security)**.
- To learn more about metadata, see **[User Metadata](/docs/user-management/onboard-users/user-metadata)**.

<br/>
---

## Need Help?

- Reach out via our [Slack Community](https://join.slack.com/t/tooljet/shared_invite/zt-2rk4w42t0-ZV_KJcWU9VL1BBEjnSHLCA)
- Or email us at [support@tooljet.com](mailto:support@tooljet.com)
- Found a bug? Please report it via [GitHub Issues](https://github.com/ToolJet/ToolJet/issues)
