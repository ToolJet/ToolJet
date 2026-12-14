---
id: query-folders
title: Query Folders
---

Query folders let you group related queries into named folders in the **Queries** panel. You can use them to manage and find queries in an application that has many queries.

## Creating a Folder

1. In the **Queries** panel, click **Add**.
2. Select **New folder**.

The folder is added to the list with the name **New folder**. To change the name, see **[Renaming a Folder](#renaming-a-folder)**.

:::info Folder naming rules
- A folder name can contain only letters (a–z, A–Z), numbers (0–9) and spaces.
- Each folder in an application version must have a unique name.
:::

<img className="screenshot-full img-l" src="/img/app-builder/connecting-with-datasouces/query-folder-create-v2.png" alt="App Builder: Create a query folder"/>

## Adding Queries to a Folder

There are three ways to add queries to a folder.

:::info
You can also use ToolJet AI's [Auto-sort Queries](/docs/build-with-ai/generate-queries#auto-sort-queries) feature to add queries inside the folder using AI.
:::

- **Create directly inside a folder**: Click the three-dot menu on a folder and select **Add new query**. The new query will be created inside that folder.
  <img className="screenshot-full img-m" src="/img/app-builder/connecting-with-datasouces/query-folder-add-query-v2.png" alt="App Builder: Add query to folder"/>
- **Move an existing query**: Click the three-dot menu on a query and select **Move to a folder**. In the **Move query to folder** dialog, select the destination folder, then click **Move queries**. <br/>
  <img className="screenshot-full img-m" src="/img/app-builder/connecting-with-datasouces/query-add-folder-v2.png" alt="App Builder: Move a query to a folder"/>
  <img className="screenshot-full img-s" src="/img/app-builder/connecting-with-datasouces/query-move-folder.png" alt="App Builder: Move query to folder dialog"/>
- **Drag and drop**: Drag an existing query from the list and drop it into the target folder.

## Renaming a Folder

Click the three-dot menu on a folder and select **Rename**. Type the new name and press **Enter** to confirm, or press **Escape** to cancel.

## Deleting a Folder

Click the three-dot menu on a folder and select **Delete**. You will be prompted to choose one of two options:

- **Delete**: Removes the folder. All queries inside are moved back to the root level.
- **Delete folder and queries**: Permanently deletes the folder along with all the queries inside it.

<img className="screenshot-full img-m" src="/img/app-builder/connecting-with-datasouces/query-folder-delete-v2.png" alt="App Builder: Delete query folder" />
