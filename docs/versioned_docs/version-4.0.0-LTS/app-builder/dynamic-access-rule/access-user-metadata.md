---
id: access-user-metadata
title: Show Region-Specific Data Using User Metadata
---

This guide shows how to use [user metadata](/docs/user-management/onboard-users/user-metadata) to change what an application shows to each user. You build a sales dashboard where users in the `US` region see US sales and users in the `EU` region see EU sales, from the same application.

## 1. Add Metadata to Users

- Go to **Workspace settings** > **Users**. Click the kebab menu (three dots) next to a user and select **Edit user details**.

    <img className="screenshot-full img-s" style={{ display: 'block', marginTop: '15px', marginBottom: '15px' }} src="/img/app-builder/access-user-metadata/edit-user-details.png" alt="Edit user details option in the Users list" />

- Under **User metadata**, click **+ Add more**, enter `region` as the key and `US` as the value, and click **Update**.

    <img className="screenshot-full img-m" style={{ display: 'block', marginTop: '15px', marginBottom: '15px' }} src="/img/user-management/profile-management/metadata.png" alt="Adding region metadata to a user" />

- Repeat the steps for other users with a different value, such as `EU`.

Only workspace admins can edit user metadata.

## 2. Create a Query That Filters by Region

- Create a new application and name it **Regional Sales Dashboard**.

- Click **+ Add** in the query panel, select **[Run JavaScript code](/docs/data-sources/run-js)**, and name the query **getRegionalSales**.

- Enter the following code. The sample data stands in for your own data source.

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

## 3. Display the Data

- Add a **[Text](/docs/component-reference/rocket/text)** component to the canvas, rename it to **salesTitle**, and set its **Text** property to:

```js
{{(globals.currentUser.metadata?.region ?? 'Your region') + ' Sales Dashboard'}}
```

<img className="screenshot-full img-s" style={{ display: 'block', marginTop: '15px', marginBottom: '15px' }} src="/img/app-builder/access-user-metadata/title-binding.png" alt="Text component showing the region in the title" />

- Add a **[Data Table](/docs/component-reference/rocket/data-table)** component, rename it to **salesTable**, and set its **Data** property to:

```js
{{queries.getRegionalSales.data}}
```

## 4. Show Content for One Region

- Add another **Text** component, rename it to **usNotice**, and enter a message for US users, such as `US team: contact the Americas sales desk.`

- Under **Additional actions**, click **fx** next to **Visibility** and enter:

```js
{{globals.currentUser.metadata?.region === 'US'}}
```

<img className="screenshot-full img-s" style={{ display: 'block', marginTop: '15px', marginBottom: '15px' }} src="/img/app-builder/access-user-metadata/notice-visibility.png" alt="Visibility of the notice set by region" />

## 5. Preview the Application

Click **Preview**. A user in the `US` region sees the US title, the US rows, and the US notice.

<img className="screenshot-full img-l" style={{ display: 'block', marginTop: '15px', marginBottom: '15px' }} src="/img/app-builder/access-user-metadata/preview-us.png" alt="Dashboard for a user in the US region" />

A user in the `EU` region sees the EU title and rows, without the US notice.

<img className="screenshot-full img-l" style={{ display: 'block', marginTop: '15px', marginBottom: '15px' }} src="/img/app-builder/access-user-metadata/preview-eu.png" alt="Dashboard for a user in the EU region" />

Metadata is loaded when the application opens. After you change a user's metadata, reload the application to see the change.

:::info
This approach personalizes what users see, but the filtering runs in the browser. To restrict which data a user can access, use **[Server-Side Variables](/docs/app-builder/dynamic-access-rule/server-side-variables)** in your queries.
:::
