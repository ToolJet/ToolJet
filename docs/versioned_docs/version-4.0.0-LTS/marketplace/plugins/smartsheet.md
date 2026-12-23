---
id: marketplace-plugin-smartsheet
title: Smartsheet
---

The Smartsheet plugin connects ToolJet to the Smartsheet REST API. After you connect, you can read and update sheets, rows and columns, and attach files and links to sheets and rows. You can also get reports, folders, workspaces and users, search sheets, and manage webhooks.

:::info NOTE
Before you follow this guide, complete the steps in [Using Marketplace plugins](/docs/marketplace/marketplace-overview#configuring-plugins).
:::

## Connection

To add a Smartsheet datasource, click **+ Add new data source** in the query panel, or open the **[Data Sources](/docs/data-sources/overview)** page from the ToolJet dashboard.

Select the **Region** of your Smartsheet account: **US**, **EU** or **AU**. Then choose one of the two **Authentication** types:

| Authentication | What You Need |
|:---------------|:--------------|
| **OAuth 2.0** | The client ID and client secret of a Smartsheet app. |
| **API Access Token** | A Smartsheet API access token. |

### OAuth 2.0

1. Create an app in the [Smartsheet Developer Portal](https://developers.smartsheet.com).
2. Copy the **Redirect URI** from the ToolJet connection form, and add it to the app's redirect URLs. For a local setup, the URI is `http://localhost:8082/oauth2/authorize`.
3. Copy the app's client ID and client secret into **Client ID** and **Client secret**.
4. Edit the **Scope(s)** field to match the scopes of your Smartsheet app. Separate the scopes with spaces.
5. Click **Connect to Smartsheet**, and approve access on the Smartsheet consent screen.
6. Click **Save data source**.

<img className="screenshot-full img-l" src="/img/marketplace/plugins/smartsheet/oauth.png" alt="Smartsheet connection form with OAuth 2.0 selected" />

The **Scope(s)** field is prefilled with these scopes:

```
READ_SHEETS WRITE_SHEETS CREATE_SHEETS READ_USERS ADMIN_USERS READ_CONTACTS ADMIN_WEBHOOKS
```

Keep only the scopes your application needs. If you request a scope that your Smartsheet app doesn't have, the consent screen can fail.

To make each user of the application sign in with their own Smartsheet account, select **Authentication required for all users**.

### API Access Token

1. In [Smartsheet](https://app.smartsheet.com), go to **Personal Settings > API Access** and click **Generate new access token**. For the detailed steps, see [Generate an API access token](https://help.smartsheet.com/articles/2482389-generate-API-key).
2. Paste it into the **API Access Token** field.
3. Click **Save**.

<img className="screenshot-full img-l" src="/img/marketplace/plugins/smartsheet/api-access-token.png" alt="Smartsheet connection form with API Access Token selected" />

## Querying Smartsheet

1. Click **+ Add** in the query panel and select the Smartsheet datasource.
2. Select an **Operation**. The list contains the endpoints of the Smartsheet REST API.
3. Enter the path, query and body parameters for the operation.
4. Click **Run** to run the query.

<img className="screenshot-full img-m" src="/img/marketplace/plugins/smartsheet/get-sheet-query.png" alt="Smartsheet query that gets a sheet by its ID" />

## Supported Operations

The **Operation** list contains the full Smartsheet REST API. The table lists the common operations.

| Method | Endpoint | Description |
|:-------|:---------|:------------|
| GET | `/users/me` | Returns the user that is signed in. Use it to check the connection. |
| GET | `/sheets` | Returns all sheets that the user can access. |
| GET | `/sheets/{sheetId}` | Returns a sheet with its rows and columns. |
| POST | `/sheets/{sheetId}/rows` | Adds one or more rows to a sheet. |
| PUT | `/sheets/{sheetId}/rows` | Updates cell values or the position of rows. |
| DELETE | `/sheets/{sheetId}/rows` | Deletes the rows listed in the `ids` query parameter, as a comma-separated list. |
| GET | `/sheets/{sheetId}/columns` | Returns all columns of a sheet. |
| POST | `/sheets/{sheetId}/columns` | Adds one or more columns to a sheet. |
| POST | `/sheets/{sheetId}/attachments` | Attaches a file or a link to a sheet. |
| POST | `/sheets/{sheetId}/rows/{rowId}/attachments` | Attaches a file or a link to a row. |
| GET | `/reports` | Returns all reports that the user can access. |
| GET | `/reports/{reportId}` | Returns a report with its data. |
| GET | `/search` | Searches all sheets that the user can access. |
| GET | `/workspaces` | Returns all workspaces that the user can access. |
| GET | `/webhooks` | Returns the webhooks that the user owns. |

## Examples

### Add a Column

Use `POST /sheets/{sheetId}/columns`. Enter the sheet ID in `sheetId`, and enter the column in the body:

```json
{
  "title": "Status",
  "type": "PICKLIST",
  "options": ["Not Started", "In Progress", "Done"],
  "index": 2
}
```

### Attach a File or a Link

Use `POST /sheets/{sheetId}/attachments` for a sheet, or `POST /sheets/{sheetId}/rows/{rowId}/attachments` for a row. The body supports three formats.

**Base64 file:** Use this for binary files such as PDFs and images.

```json
{
  "file": {
    "base64Data": "JVBERi0xLjQKJcfsj6IK...",
    "name": "invoice-1042.pdf",
    "type": "application/pdf"
  }
}
```

**Text file:** The `content` value is sent as UTF-8 text. Use this for text files.

```json
{
  "file": {
    "content": "Order 1042 shipped on 12 December.",
    "name": "shipping-notes.txt",
    "type": "text/plain"
  }
}
```

**Link:** Use this to attach a link to a file that is stored somewhere else.

```json
{
  "url": "https://files.acme.com/contracts/acme-msa.pdf",
  "name": "acme-msa.pdf",
  "attachmentType": "LINK"
}
```

## Troubleshooting

| Error | Cause and Fix |
|:------|:--------------|
| **Access token is required** | The datasource has no token. Connect with OAuth 2.0, or enter an API access token. |
| **Missing Smartsheet OAuth credentials** | **Client ID** or **Client secret** is empty. Enter both values. |
| **Missing OAuth scope** | The OAuth token doesn't have a scope that the operation needs. Add the scope to your Smartsheet app and to **Scope(s)**, then connect again. |
| **OAuth token expired or invalid** | ToolJet couldn't refresh the token. Click **Connect to Smartsheet** again. |
| **Rate limited** | Smartsheet limited the number of requests. Wait, then run the query again. |
