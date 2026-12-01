# `s3`

Documentation on: https://docs.tooljet.com/docs/data-sources/aws-s3

## Reading objects

"Read object" returns the content in `Body`. Text objects (`text/*`, JSON, XML, JavaScript, YAML, SQL, NDJSON, any `+json` or `+xml` type) come back as a UTF-8 string with `BodyEncoding: "utf-8"`. Objects with no content type, or a generic `application/octet-stream` / `binary/octet-stream`, are read as text when their bytes are valid UTF-8. Anything else (PDFs, images, archives) comes back as base64 with `BodyEncoding: "base64"`. Objects over 25 MB with a binary content type, such as a PDF or an image, are rejected before they are read; use a signed URL instead.
