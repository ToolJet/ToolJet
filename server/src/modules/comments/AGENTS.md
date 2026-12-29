# comments module

Comment threads that builders pin to an app in the Visual or React Builder, and their replies (glossary: Comment Thread, Comment, Anchor, Detached thread). Enterprise feature; the CE service answers 501.

## Domain terms

- **Comment Thread** (`AppCommentThread`, `app_comment_threads`) — belongs to the app, not a version; `open` or `resolved`.
- **Comment** (`AppComment`, `app_comments`) — a message in a thread; `mentions` holds mentioned user ids.
- **Anchor** — `anchor_type` `component` (`anchor_ref` = component `co_relation_id`), `code` (`anchors` = `{ source?: { file, line, col, tag, index, chain? }, selector, fingerprint?: { text, label }, group? }`, `anchor_index` = which selector match) or `canvas`. `offset_x`/`offset_y` are percentages of the anchor's box.
- **Detached** — computed by the client when the anchor matches nothing; never stored.

## Key files

| File | Role |
|---|---|
| `module.ts` | Loads the controller and service per edition (`getProviders`) |
| `controller.ts` | Every route, its guards and DTOs; serializes through the response DTOs |
| `service.ts` | The contract; CE methods throw `NotImplementedException` (501) |
| `dto/index.ts` | Requests: `CreateThreadDto` = `{ anchor: ThreadAnchorDto, comment: CommentBodyDto }`. Responses: thread, thread detail (with `comments`), thread summary (`firstComment`, `commentCount`, `lastActivityAt`), comment |
| `repository.ts` | Workspace-scoped lookups for the guard, and the reads (users joined with id and name only) |
| `guards/validate-comment-thread.guard.ts` | `:threadId` / `:commentId` routes: sets the thread's app as `tj_resource_id` |
| `guards/valid-comment-app.guard.ts` | `ValidAppGuard` for the routes of an app, and a 404 unless the app is a front-end app (not a module or workflow) |
| `ability/` | Edit access to the app grants every feature; view-only access (end users) grants nothing |
| `constants/features.ts` | Every feature: `LICENSE_FIELD.VALID`, `shouldNotSkipPublicApp: true` |

Routes: `apps/:id/comment-threads` (list, create) and `apps/:id/comment-people` (mention search: active members who can edit the app, by name; no emails) use `ValidCommentAppGuard`; `comment-threads/:threadId[...]` and `comments/:commentId` use `ValidateCommentThreadGuard`.

## Edition split

- EE implementation: `server/ee/comments/` — the controller only swaps in the EE service; the service holds the rules below.
- Gated by any valid licence (`LICENSE_FIELD.VALID`), not a dedicated licence term.

## Business rules (EE service)

- A thread is created with its first comment, in one transaction; deleting a thread's last comment deletes the thread. So every thread has at least one comment.
- A reply on a resolved thread reopens it. Any editor may resolve, reopen or re-attach a thread.
- Only the author edits a comment (admins included). The author or a workspace admin deletes a comment; the creator or a workspace admin deletes a thread.
- Mentions must be active members of the workspace who can edit the app (400 otherwise).
- Comment bodies must not be blank. `anchorIndex` is at most `ANCHOR_INDEX_MAX`. A `pageCoRelationId`/`pageId` must belong to a version of the app (400).
- Deleting a comment and adding a reply lock the thread row first (`lockThread`), so the last comments of a thread cannot be deleted at once and leave an empty thread, and a reply never meets a deleted thread (404). A thread read or write that finds it gone is a 404.
- Only the anchor fields of the anchor's type are stored (`anchorColumns`): `anchorRef` for `component`, `anchors` and `route` for `code`.
- An anchor reference (`anchorRef`, `pageCoRelationId`) is the row's `co_relation_id`, or its own id when it has none and its version is released (status PUBLISHED or the app's current version): released rows are never written. A component is sent as `componentId`, a page as `pageId` (or an existing `pageCoRelationId`), any version of the app; one outside the app is a 400. In an unreleased version a missing co_relation_id is assigned, and the version's and app's `updated_at` are put back afterwards, because database triggers move them on any write and a comment is not an edit.
- Thread responses carry `anchorInApp` (some version of the app still has the component or page) and, in the list, `mentionedUserIds` (distinct over all comments). The list takes `status` and `q` (any comment body contains it, case-insensitive, LIKE-escaped).

## Notifications (EE `comments/notifier.ts`)

- After the change commits, never failing it: mentioned users get an in-app notification and an email; on a reply, the thread's creator and earlier commenters get an in-app notification only. Never the actor; an edit tells only the mentions it adds. The email goes only to someone not yet notified for that comment (same `dedupeKey` as the in-app notice), so removing and re-adding a mention does not email again.
- Only people who can edit the app hear, and only they are offered for a mention (`CommentAccess.canComment` in EE `comments/access.ts`, on `commentAccess` shared with the ability). `userType` must reach the ability service, or super admins are missed.
- Link: `/<workspace slug>/apps/<app slug>?thread=<id>`; `metadata.source` is `comments`. Email: `SEND_COMMENT_MENTION_EMAIL`, template `src/mails/comment_mention.hbs`.
- Mention tokens in a body are `@[Name](userId)` (as in version reviews); notifications show them as `@Name`. Names shown come from the users' records, never from the token text. The `mentions` array, not the body, decides who is told.

## Invariants & gotchas

- A thread or comment of another workspace must be "not found": the repository lookups filter by `organization_id`, the guard never trusts the id alone. Covered by `test/modules/comments/e2e/repository.spec.ts`.
- `shouldNotSkipPublicApp` must stay on every feature: without it `AbilityGuard` skips permission checks on public apps.
- Author-only rules are not expressible in the ability: the controller passes `canModerate` (workspace admin or super admin) and the service decides.
- Use query builders for reads that join users: `findOne` with a partial relation `select` plus relation `order` makes TypeORM build a broken DISTINCT query.
- Known gap (to revisit): undoing a component delete, or pasting a cut back, re-creates the component with a fresh co_relation_id, so its threads stay detached until re-attached. A per-version record of deleted components' identities would restore it.
- Personal access tokens cannot reach comments (`PAT_UNASSIGNED_MODULES`).
- Comments are collaboration data, not app data: import/export, clone, new versions and git sync never carry them; deleting the app cascades to them, deleting a version leaves them. A new version keeps each component's co_relation_id, so a pin shows on every version. Locked by EE `test/modules/comments/e2e/comments-app-data.spec.ts` (which also pins the cut-and-paste gap above: flip it when fixed).
- Migrations: `CreateAppCommentThreads1796620507000` (tables), `AddAppCommentForeignKeys1796620507001` (keys to `organizations`, `apps`, `users`), `DropLegacyCommentTables1796620507002` (the removed x/y `threads`/`comments`/`comment_users` tables), `AddAppCommentIndexes1796620507003` (user, creator and workspace keys).

## Related modules

- `apps` — `ValidAppGuard` and the app permission shape the ability reads.
- `notifications`, `email` — in-app notifications and the mention email.
