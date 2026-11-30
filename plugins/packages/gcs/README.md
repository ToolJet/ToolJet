# `gcs`

Documentation on: https://docs.tooljet.com/docs/data-sources/gcs


## Reading objects

"Read file" returns the content in `Body`. Text objects (`text/*`, JSON, XML, JavaScript, YAML, or no content type with valid UTF-8 bytes) come back as a UTF-8 string with `BodyEncoding: "utf-8"`. Anything else (PDFs, images, archives) comes back as base64 with `BodyEncoding: "base64"`; before this change binary objects were returned as damaged text.
