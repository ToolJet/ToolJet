# Files module

The files repository stores binary data for user avatars and marketplace plugin assets. The authenticated `GET /files/:id` route serves user avatars.

## Key files

| File | Role |
| --- | --- |
| `controller.ts` | Routes avatar reads through the JWT and file ability guards |
| `repository.ts` | Stores file rows and resolves avatar ownership for the ability guard |
| `avatar-image-type.ts` | Detects the supported raster formats from image signatures |
| `service.ts` | Serves stored profile avatars |

## Invariants

- Keep access checks in the guards. Marketplace assets use the repository while the plugins module serves them through its own path.
- The profile module owns avatar upload and image processing.
