---
id: access-user-metadata
title: Build Dynamic Applications Using User Metadata
---

User metadata lets you associate custom attributes with workspace users and use them to configure queries and personalize applications. This guide covers two examples: authenticating API requests with a user's API key and displaying sales data for the user's assigned region.

## Prerequisites

- A ToolJet workspace, an admin who can update user details, and access to the Visual Builder.
- Two test users with access to the application.
- An Enterprise plan for server-side variables. See [Server-Side Variables](/docs/app-builder/dynamic-access-rule/server-side-variables) for availability and limitations.
- A test API that supports per-user credentials for the API example, and a PostgreSQL data source for the sales example.

## Adding User Metadata

1. From the dashboard, click the settings icon and navigate to **Workspace settings > Users**.
2. Open the three-dot menu next to the user and select **Edit user details**.
    <img className="screenshot-full img-m" style={{ marginTop: '15px' }} src="/img/user-management/profile-management/user-details.png" alt="Edit a workspace user's details" />
3. Under **User metadata**, click **+ Add more** and enter the key and value.
    <img className="screenshot-full img-m" style={{ marginTop: '15px' }} src="/img/user-management/profile-management/metadata.png" alt="Add a user metadata key and value" />
4. Click **Update**. Repeat for the second user.

Metadata is workspace-specific. Values are encrypted in the database and masked in the user management interface. See [User Metadata](/docs/user-management/onboard-users/user-metadata) for more information.

## Accessing Metadata in an Application

For non-sensitive component properties and UI logic, access the current user's metadata with:

```js
{{globals.currentUser.metadata.region}}
```

To access the full metadata object, use `{{globals.currentUser.metadata}}`. Replace `region` with the key you want to access.

For credentials or protected data filters, use the server-side variant in the **Query Manager**:

```js
{{globals.server.currentUser.metadata.region}}
```

:::info
Client-side metadata is accessible in the browser and is not an authorization boundary. Server-side variables resolve using the authenticated user on the backend. See [Server-Side Variables](/docs/app-builder/dynamic-access-rule/server-side-variables) for supported uses and limitations.
:::

## Authenticating API Requests with a User-Specific API Key

In this example, each employee has a separate API key for an external service. The same application sends a request using the key of the employee running the query.

1. Add the metadata key `api_key` for each test user. Assign a different valid test credential to each user. Do not use real credentials in screenshots or examples.
2. Open an application and connect a **REST API** data source to your test service. In the **Query Manager**, create a query named `getMyProfile`.
3. Select **GET** and enter the service's authenticated profile endpoint. For example, `https://api.example.com/me` is illustrative; replace it with the actual endpoint.
4. If the API uses bearer authentication, add the following header under **Headers**:

    | Key | Value |
    |:----|:------|
    | `Authorization` | `Bearer {{globals.server.currentUser.metadata.api_key}}` |

    If the service expects an API key header instead, use its required header name, such as `X-API-Key`, and the expression without the `Bearer` prefix. Avoid adding a shared authorization header as well.
5. Run `getMyProfile` and bind the non-sensitive response to a Text or Table component as needed. Release the application for the test users.
6. Sign in as each employee in separate browser sessions and run the same query. The service should identify each employee using their own key and return the data permitted for that user. Test a missing, revoked, or invalid key and confirm the service rejects the request.

:::caution
Handle errors without exposing credentials. Do not display or log API keys, place them in URLs, or return them in query results. Masking in the management interface does not prevent client exposure. Verify that request headers and query responses do not reveal credentials.
:::

## Displaying Region-Specific Sales Data

In this example, a sales dashboard displays records for the current user's assigned region. User A is assigned `India` and User B is assigned `USA`.

1. Add the `region` metadata key to both users, using `India` for User A and `USA` for User B. Values must match the region values in the sales records.
2. In a test PostgreSQL database, create and populate a sample table. Revenue values are illustrative and use a common reporting currency.

    ```sql
    CREATE TABLE sales (
      id integer PRIMARY KEY,
      region text NOT NULL,
      product text NOT NULL,
      revenue numeric NOT NULL
    );

    INSERT INTO sales VALUES
      (1, 'India', 'Laptop', 1200),
      (2, 'India', 'Monitor', 400),
      (3, 'USA', 'Laptop', 1800),
      (4, 'USA', 'Monitor', 600);
    ```
3. In the application, create a PostgreSQL query named `getRegionalSales` and enter the following SQL:

    ```sql
    SELECT id, region, product, revenue
    FROM sales
    WHERE region = '{{globals.server.currentUser.metadata.region}}';
    ```

    Use controlled, administrator-assigned region values. For production, use supported parameterization where applicable and enforce authorization at the query or database layer. Missing or unrecognized regions must not fall back to unrestricted access. See [Row Level Security](/docs/app-builder/dynamic-access-rule/row-level-security).
4. Add a **Table** component and set its **Data** property to:

    ```js
    {{queries.getRegionalSales.data}}
    ```

    In the query settings, enable **Run this query on application load** if the table should load automatically.
5. Add a **Text** component and set its text to a title using non-sensitive client-side metadata:

    ```js
    {{(globals.currentUser.metadata?.region ?? 'Your region') + ' Sales Dashboard'}}
    ```

    Optionally, set an India-specific notice's **Visibility** expression to `{{globals.currentUser.metadata?.region === 'India'}}`. An equivalent notice can check for `USA`. Visibility controls presentation; it does not restrict access to the underlying data.
6. Release the application and sign in as each test user. User A should see the India rows, Laptop (1200) and Monitor (400); User B should see the USA rows, Laptop (1800) and Monitor (600). Test a user without a region and verify that no sales records are returned.

## Next Steps

Use metadata for attributes such as department, branch, tenant, or language. Combine presentation logic with query-level permissions and server-side row filtering when access must be enforced.
