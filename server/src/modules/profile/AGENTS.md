# Profile module

The profile module manages the signed-in user's details, preferences, avatar, and password. EE extends the base controller and service to add MFA.

## Key files

| File | Role |
| --- | --- |
| `controller.ts` | Authenticated profile and avatar endpoints |
| `avatar-normalizer.ts` | Processes profile avatar images before storage |
| `animated-png.ts` | Preserves APNG frames, delays and loop count when re-encoding |
| `animated-png-worker.ts` | Owns the profile image worker and its lifecycle |
| `service.ts` | Normalizes before the avatar replacement transaction and records the audit context |
| `util.service.ts` | Updates the avatar reference and removes the old file in the same transaction |

## Invariants

- Accept JPEG, PNG including APNG, GIF, and WebP. Keep animation when the file fits processing limits.
- A failed avatar update leaves the current avatar in place.
- The files module serves stored avatars.
