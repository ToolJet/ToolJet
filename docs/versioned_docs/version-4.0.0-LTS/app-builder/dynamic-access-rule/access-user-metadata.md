---
id: access-user-metadata
title: Build Dynamic Applications Using User Metadata
---

<br/>

User metadata lets you store custom key-value attributes on each workspace user, such as `region`, `department`, or `branch`. Applications can read the metadata of the logged-in user and change what they display, so one application can serve users in different regions or teams.

This guide builds a sales dashboard that changes its title, rows, and notices based on the `region` metadata of the logged-in user.

<!-- TODO screenshot: recapture the images in /img/app-builder/access-user-metadata/ at 2× device scale, light theme. Current captures are 1×. -->

## Adding Metadata to a User

Only workspace admins can add or edit user metadata.

1. From the dashboard, click the settings icon and go to **Workspace settings** > **Users**. Click the kebab menu (three dots) next to the user and select **Edit user details**.
    <img className="screenshot-full img-m" style={{ display: 'block', marginTop: '15px' }} src="/img/user-management/profile-management/user-details.png" alt="Edit user details option in the Users list" />
2. Under **User metadata**, click **+ Add more**, enter `region` as the key and `India` as the value, and click **Update**. The value is masked in the form and encrypted when stored.
    <img className="screenshot-full img-m" style={{ display: 'block', marginTop: '15px' }} src="/img/user-management/profile-management/metadata.png" alt="Adding a key and value to user metadata" />
3. Repeat the steps for other users, for example `region` set to `USA`. The value must match the data you filter on later, including case.

Metadata is workspace-specific. Refer to **[User Metadata](/docs/user-management/onboard-users/user-metadata)** for more information.

## Accessing Metadata in an Application

The metadata of the logged-in user is available under `globals.currentUser.metadata`. To check the values, open an application, click **Inspector** at the bottom of the App Builder, and expand **Globals** > **currentUser** > **metadata**.

<img className="screenshot-full img-full" style={{ display: 'block', marginTop: '15px' }} src="/img/app-builder/access-user-metadata/inspector-metadata.png" alt="Metadata of the current user in the Inspector" />

Use it anywhere you can write an fx expression:

```js
{{globals.currentUser.metadata?.region}}
```

:::caution
The `metadata` object exists only when the user has at least one metadata key. For a user without metadata, `globals.currentUser.metadata.region` makes a Run JavaScript query fail with `Cannot read properties of undefined (reading 'region')`. Always use optional chaining (`?.`) and handle the missing value.
:::

## Building a Region-Specific Dashboard

1. Create an application, add a **[Text](/docs/component-reference/rocket/text)** component named `salesTitle`, and set its **Text** property to the following. Users without a `region` see "Your region Sales Dashboard".
    ```js
    {{(globals.currentUser.metadata?.region ?? 'Your region') + ' Sales Dashboard'}}
    ```
    <img className="screenshot-full img-full" style={{ display: 'block', marginTop: '15px' }} src="/img/app-builder/access-user-metadata/title-binding.png" alt="Text component title bound to the region metadata" />
2. Open the **Query Panel**, click **+ Add**, and select **[Run JavaScript code](/docs/data-sources/run-js)**. Rename the query to `getRegionalSales` and enter the following code. The sample data stands in for your data source.
    ```js
    const sales = [
      { id: 1, region: 'India', product: 'Laptop', revenue: 1200 },
      { id: 2, region: 'India', product: 'Monitor', revenue: 400 },
      { id: 3, region: 'USA', product: 'Laptop', revenue: 1800 },
      { id: 4, region: 'USA', product: 'Monitor', revenue: 600 },
    ];

    const region = globals.currentUser.metadata?.region;

    return sales.filter((row) => row.region === region);
    ```
3. In the query's **Settings** tab, enable **Run this query on application load**. Click **Preview** to check the result. For a user with `region` set to `India`, the query returns only the India rows.
    <img className="screenshot-full img-s" style={{ display: 'block', marginTop: '15px' }} src="/img/app-builder/access-user-metadata/query-preview.png" alt="Query preview returning the India rows" />
4. Add a **[Data Table](/docs/component-reference/rocket/data-table)** component named `salesTable` and set its **Data** property to:
    ```js
    {{queries.getRegionalSales.data}}
    ```
5. Add another **Text** component named `indiaNotice` for an India-only message. Under **Additional actions**, click **fx** next to **Visibility** and enter:
    ```js
    {{globals.currentUser.metadata?.region === 'India'}}
    ```
    <img className="screenshot-full img-full" style={{ display: 'block', marginTop: '15px' }} src="/img/app-builder/access-user-metadata/notice-visibility.png" alt="Visibility of the notice bound to the region metadata" />
6. Click **Preview**. A user with `region` set to `India` sees the India title, the two India rows, and the India notice.
    <img className="screenshot-full img-l" style={{ display: 'block', marginTop: '15px' }} src="/img/app-builder/access-user-metadata/preview-india.png" alt="Dashboard previewed by a user in the India region" />

## Testing with Different Users

Metadata is loaded when the application opens. After you change a user's metadata, reload the application to see the change.

- **User with `region` set to `USA`**: The title shows "USA Sales Dashboard", the table shows the two USA rows, and the India notice is hidden.
    <img className="screenshot-full img-l" style={{ display: 'block', marginTop: '15px' }} src="/img/app-builder/access-user-metadata/preview-usa.png" alt="Dashboard previewed by a user in the USA region" />
- **User without a `region`**: The title shows "Your region Sales Dashboard", the table is empty, and the notice is hidden.
    <img className="screenshot-full img-l" style={{ display: 'block', marginTop: '15px' }} src="/img/app-builder/access-user-metadata/preview-no-region.png" alt="Dashboard previewed by a user without region metadata" />

## Restricting Data by User

`globals.currentUser.metadata` is resolved in the browser. Users can see their own metadata in the browser, and a Run JavaScript query sends all of its data to the browser before filtering it. Use client-side metadata to personalize the interface, not to restrict access to data.

To restrict the data a user can access, use **[Server-Side Variables](/docs/app-builder/dynamic-access-rule/server-side-variables)** in your data source queries, such as `{{globals.server.currentUser.metadata.region}}`. Server-side variables are resolved on the server and are available on Enterprise plans. Refer to **[Row Level Security](/docs/app-builder/dynamic-access-rule/row-level-security)** for an example.
