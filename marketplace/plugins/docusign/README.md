# DocuSign

Send, sign and manage envelopes, templates and recipients with the DocuSign eSignature REST API v2.1.

## Connect

Create an app under **Apps and Keys** in DocuSign to get an integration key, then pick a method:

- **OAuth 2.0 (user login):** needs the integration key as Client ID, and a secret key. Add
  `<your ToolJet URL>/oauth2/authorize` as a redirect URI on the app. Click **Connect to Docusign**, approve
  access, then click **Save data source**.
- **JWT (service integration):** needs the integration key, the GUID of the user that queries run as, and
  an RSA private key. That user must grant consent once. If consent is missing, the error contains the
  link to open; its redirect URI must also be registered on the app.

Leave **API Account ID** blank to use the user's default account. The API host for the account is looked up
from DocuSign, so there is no base URL to set.

## Queries

- Object and array fields take JSON.
- File uploads take a File Picker file object or a base64 string.
- File downloads return `{ name, type, base64Data }`.

## Specs

The files in `openapi-specs/` are generated from DocuSign's `esignature.rest.swagger-v2.1.json`. To update them,
download the new version of that file and run this from `marketplace/`:

```bash
node plugins/docusign/scripts/build-specs.mjs <path to the downloaded file>
```

The script converts the file to OpenAPI 3 and trims it. Do not use the original directly: its schemas are
circular, and the query editor saves the fully expanded operation with each query. The trimmed files keep every
operation, parameter and top-level body field, and drop nested schemas, response schemas, and the `accountId`
parameter, which comes from the connection. `POST .../chunked_uploads` is declared as JSON instead of multipart.
