---
id: marketplace-plugin-zohosign
title: Zoho Sign
---

ToolJet can connect to Zoho Sign to send, sign and manage documents, templates and signer groups through the Zoho Sign API.

:::info
**NOTE:** **Before following this guide, it is assumed that you have already completed the process of [Using Marketplace plugins](/docs/marketplace/marketplace-overview#using-marketplace-plugins)**.
:::

## Connection

Zoho Sign uses OAuth 2.0. Queries run as the Zoho user who signs in.

1. Open the Zoho API console for your region, such as `https://api-console.zoho.com`, and create a **Server-based Application**.
2. Add the **Redirect URI** shown on the ToolJet form to the application, and copy its client ID and client secret.
3. In ToolJet, fill in the fields below.
4. Click **Connect to Zoho sign** and approve access.
5. Click **Save data source**.

| Field | Description |
|-------|-------------|
| **Data center** | Region of your Zoho account. Open Zoho Sign and check the address: `sign.zoho.eu` means Europe. The application must be created in the same region. |
| **Client ID** | Client ID from the Zoho API console. |
| **Client secret** | Client secret from the Zoho API console. |
| **Scope(s)** | Permissions to request, separated by commas. The default covers documents and templates. Signer groups also need `ZohoSign.account.READ` to list them, and `ZohoSign.account.CREATE` or `ZohoSign.account.UPDATE` to create or change them. |

If a query fails with `9040: Invalid Oauth Scope`, add the missing scope, connect again and save.

Turn on **Authentication required for all users** if each user should sign in with their own Zoho account. It cannot be used with public apps.

## Querying Zoho Sign

1. Create a query and select the Zoho Sign data source.
2. Choose an operation.
3. Fill in the parameters.

- Object and array fields take JSON.
- `file` takes a File Picker file object, a list of them, or a base64 string.
- PDF downloads return `{ name, type, base64Data }`.
- Requests stop after 60 seconds. To allow longer uploads or downloads, set `ZOHOSIGN_TIMEOUT_MS` on the ToolJet server, in milliseconds.

### List documents waiting for signatures

**Operation:** `GET /v1/requests`

| Parameter | Example |
|-----------|---------|
| `request_status` | `inprogress` |
| `row_count` | `20` |
| `start_index` | `1` |
| `search_columns` | `{ "recipient_email": "jane@example.com" }` |

### Send a document for signature

This takes two queries. First, create a draft with `POST /v1/requests`:

| Field | Example |
|-------|---------|
| `file` | `{{components.filepicker1.file}}` |
| `request_name` | `Rental agreement` |
| `actions` | `[{ "action_type": "SIGN", "recipient_name": "Jane Doe", "recipient_email": "jane@example.com", "signing_order": 0, "verify_recipient": false }]` |

The response contains the `request_id`, an `action_id` for each recipient, and a `document_id` for each file. Use them to place a signature field and send the document with `POST /v1/requests/{request_id}/submit`:

| Field | Example |
|-------|---------|
| `request_id` | `{{queries.createDocument.data.requests.request_id}}` |
| `actions` | `[{ "action_id": "<action_id>", "action_type": "SIGN", "fields": { "image_fields": [{ "field_name": "Signature", "field_label": "Signature", "field_type_name": "Signature", "document_id": "<document_id>", "action_id": "<action_id>", "is_mandatory": true, "page_no": 0, "x_coord": 20, "y_coord": 80, "abs_width": 22, "abs_height": 5 }] } }]` |

### Download a signed document

**Operation:** `GET /v1/requests/{request_id}/pdf`

Set `with_coc` to `true` to include the completion certificate, and `merge` to `true` to get one PDF when the document has several files.
