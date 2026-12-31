---
id: marketplace-plugin-docusign
title: DocuSign
---

ToolJet can connect to DocuSign to send, sign and manage envelopes, templates and recipients through the DocuSign eSignature REST API v2.1.

:::info
**NOTE:** **Before following this guide, it is assumed that you have already completed the process of [Using Marketplace plugins](/docs/marketplace/marketplace-overview#using-marketplace-plugins)**.
:::

## Connection

First, create an app under **Apps and Keys** in DocuSign to get an integration key. A free DocuSign developer account works with the **Demo (developer sandbox)** environment.

These fields apply to both authentication methods:

| Field | Description |
|-------|-------------|
| **Environment** | **Demo (developer sandbox)** or **Production**. |
| **API Account ID** | Optional. Leave it blank to use the user's default account. To use another account, copy its **API Account ID** from **Apps and Keys**. |

### OAuth 2.0 (user login)

Queries run as the DocuSign user who signs in.

1. In your DocuSign app, generate a secret key and add the **Redirect URI** shown on the ToolJet form.
2. In ToolJet, enter the integration key as **Client ID** and the secret key as **Client secret**.
3. Click **Connect to Docusign** and approve access.
4. Click **Save data source**.

Turn on **Authentication required for all users** if each user should sign in with their own DocuSign account. It cannot be used with public apps.

### JWT (service integration)

Queries run as one DocuSign user, with no login prompt.

1. In your DocuSign app, generate an RSA key pair and add `<your ToolJet URL>/oauth2/authorize` as a redirect URI.
2. In ToolJet, enter the **Integration key**, the **User ID** of the user that queries run as, and the **RSA private key**, including the BEGIN and END lines.
3. Click **Test connection**. If that user has not granted consent yet, the error contains a link. Open it, sign in as that user and approve access, then test again. DocuSign can take a minute to recognize a new key or consent, so wait and retry if the first test still fails.
4. Click **Save**.

## Querying DocuSign

1. Create a query and select the DocuSign data source.
2. Choose an entity, such as **Envelopes**, and then an operation.
3. Fill in the parameters. The account ID is added for you.

- Object and array fields take JSON.
- File uploads take a File Picker file object or a base64 string.
- File downloads return `{ name, type, base64Data }`.

### List envelopes waiting for your signature

**Operation:** `GET /v2.1/accounts/{accountId}/envelopes`

| Parameter | Example |
|-----------|---------|
| `folder_ids` | `awaiting_my_signature` |
| `from_date` | `2026-01-01` |

### Send an envelope for signature

**Operation:** `POST /v2.1/accounts/{accountId}/envelopes`

| Field | Example |
|-------|---------|
| `emailSubject` | `Please sign this document` |
| `status` | `sent`, or `created` to save a draft |
| `documents` | `[{ "documentId": "1", "name": "Agreement.pdf", "documentBase64": "<base64>" }]` |
| `recipients` | `{ "signers": [{ "recipientId": "1", "name": "Jane Doe", "email": "jane@example.com" }] }` |

### Download a document

**Operation:** `GET /v2.1/accounts/{accountId}/envelopes/{envelopeId}/documents/{documentId}`

Set `documentId` to a document's ID, `combined` for all documents in one PDF, or `archive` for a ZIP file.
