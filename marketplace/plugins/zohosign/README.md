# Zoho Sign

Send, sign and manage documents, templates and signer groups with the Zoho Sign API v1.

## Connect

Register a **Server-based Application** in the Zoho API console of your region to get a client ID and secret, and
add `<your ToolJet URL>/oauth2/authorize` as an authorized redirect URI. Pick the **Data center** your Zoho account
is in, click **Connect to Zoho sign**, approve access, then click **Save data source**.

## Queries

- Object and array fields take JSON.
- `file` takes a File Picker file object, a list of them, or a base64 string.
- PDF downloads return `{ name, type, base64Data }`.
- Requests stop after 60 seconds. To allow longer uploads or downloads, set `ZOHOSIGN_TIMEOUT_MS` on
  the ToolJet server, in milliseconds.

## Spec

`openapi-specs/zohosign.json` is generated from Zoho's OpenAPI file, which dates from 2021. The script adds the
endpoints and inputs that file lacks:

```bash
curl -sL https://api.swaggerhub.com/apis/zohosign/zohosign_api/1.0.0 -o /tmp/zohosign.json
node plugins/zohosign/scripts/build-spec.mjs /tmp/zohosign.json   # from marketplace/
```

It differs from the wire format in one way. Zoho takes most inputs as JSON inside a single `data` field. The query
form only shows top-level fields, so the spec lists the inner fields directly and `lib/index.ts` wraps them in `data`
when sending. List filters are wrapped in the same way.

Zoho validates a request before it checks the token, so an invalid token is enough to test the request format:
error 9041 means the format was accepted, and "Extra key found" means it was not.
