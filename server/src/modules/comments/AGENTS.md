# comments module

Comment threads that builders pin to an app in the Visual or React Builder, and their replies (glossary: Comment Thread, Comment, Anchor, Detached thread). Enterprise feature; CE serves 501.

## Domain terms

- **Comment Thread** (`AppCommentThread`, `app_comment_threads`) — belongs to the app, not a version; `open` or `resolved`.
- **Comment** (`AppComment`, `app_comments`) — a message in a thread; `mentions` holds mentioned user ids.
- **Anchor** — `anchor_type` `component` (`anchor_ref` = component `co_relation_id`), `code` (`anchors` = `{ source?, selector }`) or `canvas`. `offset_x`/`offset_y` are percentages of the anchor's box.
- **Detached** — computed by the client when the anchor matches nothing; never stored.

## Key files

| File | Role |
|---|---|
| `module.ts` | Registers the CE controller (switches to edition paths when the EE controller lands) |
| `controller.ts` | CE stubs: every route throws `NotImplementedException` (501) |
| `repository.ts` | `findThreadAppId` / `findCommentAppId`: workspace-scoped lookups for the guard |
| `guards/validate-comment-thread.guard.ts` | `:threadId` / `:commentId` routes: sets the thread's app as `tj_resource_id` |
| `ability/` | Edit access to the app grants every feature; view access grants `LIST_THREADS` and `GET_THREAD` |
| `constants/features.ts` | Every feature: `LICENSE_FIELD.VALID`, `shouldNotSkipPublicApp: true` |

Routes: `apps/:id/comment-threads` (list, create) use `ValidAppGuard`; `comment-threads/:threadId[...]` and `comments/:commentId` use `ValidateCommentThreadGuard`.

## Edition split

- EE implementation: `server/ee/comments/` (controller, service, DTOs).
- Gated by any valid licence (`LICENSE_FIELD.VALID`), not a dedicated licence term.

## Invariants & gotchas

- A thread or comment of another workspace must be "not found": the repository lookups filter by `organization_id`, the guard never trusts the id alone. Covered by `test/modules/comments/e2e/repository.spec.ts`.
- `shouldNotSkipPublicApp` must stay on every feature: without it `AbilityGuard` skips permission checks on public apps.
- Author-only rules (editing or deleting someone else's comment) are not expressible in the ability; the service enforces them.
- Personal access tokens cannot reach comments (`PAT_UNASSIGNED_MODULES`).
- Comments are collaboration data, not app data: import/export, clone and git sync never carry them.
- Migrations: `CreateAppCommentThreads1796620507000` (tables), `AddAppCommentForeignKeys1796620507001` (keys to `organizations`, `apps`, `users`), `DropLegacyCommentTables1796620507002` (the removed x/y `threads`/`comments`/`comment_users` tables).

## Related modules

- `apps` — `ValidAppGuard` and the app permission shape the ability reads.
- `notifications`, `email` — mentions and replies (to come).
