---
id: query-permissions
title: Query Permissions
---

You can configure query-level permissions to allow only selected end users or user groups to run the query.

## Configuring Query Level Permission

Follow these steps to configure query level permission:

**Role Required**: Admin or Builder

1. Click the kebab menu (three dots) next to the query name in the **Queries** panel. <br/>
   <img className="screenshot-full img-m" style={{ marginTop: '15px' }} src="/img/app-builder/connecting-with-datasouces/query-permission-kebab-v2.png" alt="App Builder: Create queries"/>
2. Select **Query permission**. <br/>
   <img className="screenshot-full img-s" style={{ marginTop: '15px' }} src="/img/app-builder/connecting-with-datasouces/query-permission.png" alt="App Builder: Component library"/>
3. Select the **Type**:
   - **All users with access to the app**: Grants access to all users who can access the application.
   - **Users**: Select specific users from the dropdown. Note: These users must already have access to the application.
   - **User groups**: Restricts access to members of selected user groups. Note: The selected user groups must have access to the application.
     <img className="screenshot-full img-s" style={{ marginTop: '15px' }} src="/img/app-builder/connecting-with-datasouces/permission-type.png" alt="App Builder: Component library"/>

**Note**: If a query's permissions have been configured by an admin and the builder is not included in the allowed users or groups, the builder will not be able to run or modify the query or its permissions.
