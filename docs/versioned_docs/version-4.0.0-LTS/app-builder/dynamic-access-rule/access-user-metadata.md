---
id: access-user-metadata
title: Access User Metadata in an Application
---

User metadata lets you use attributes associated with the current workspace user in an application. For example, you can display a user's region or use it in a query.

## Accessing User Metadata

1. Ask an admin to add a `region` key and a value to your user metadata. See [Adding User Metadata](/docs/user-management/onboard-users/user-metadata#adding-user-metadata) for the steps.
2. Open an application in the App Builder and drag a **Text** component onto the canvas.
3. Select the component and enter the following expression in its text input:
    ```js
    {{globals.currentUser.metadata.region}}
    ```
    The component displays the `region` value for the current user. Replace `region` with another metadata key to access that value.
4. To access all metadata for the current user, use:
    ```js
    {{globals.currentUser.metadata}}
    ```

:::info
Metadata values are masked in the user management interface but are available to the application through `globals.currentUser.metadata`. Use this client-side variable only for non-sensitive display and UI logic; do not rely on it to enforce access to protected data.
:::

## Using Metadata in a Query

For protected data filters or credentials, reference the server-side variable in the **Query Manager**. For example:

```js
{{globals.server.currentUser.metadata.region}}
```

Server-side variables require an Enterprise plan and are available in the Query Manager, with the limitations described in [Server-Side Variables](/docs/app-builder/dynamic-access-rule/server-side-variables). The metadata key must exist for the user running the query.
