/*
  CE has no public or signed file links: Storage is an enterprise feature, and with no files there is nothing to link
  to, so these routes don't exist here (404). The EE StoragePublicController (ee/storage/public.controller.ts) serves
  GET /api/storage/public/:token and GET /api/storage/signed/:organizationId/:encodedKey. This file exists so the module can load
  'public.controller' in either edition.
*/
export {};
