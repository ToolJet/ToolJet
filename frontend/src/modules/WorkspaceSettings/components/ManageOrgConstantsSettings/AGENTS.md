# ManageOrgConstantsSettings module

The Workspace Constants page (route `/workspace-constants`): lists, creates, edits, pins and deletes Workspace Constants and Workspace Secrets across the workspace's Environments. It talks to the v2 API (`/api/v2/organization-constants`); the backend contract is in `server/src/modules/organization-constants/AGENTS.md`. Code says `organization` for Workspace.

## Domain terms

- **Constant Type**: `Global` or `Secret` (a tab). A Global and a Secret can share a name.
- **Constant Source**: `workspace` (database row) or `env` (server environment variable, read-only). Shown as Workspace and `.env`. Not an Environment (dev/staging/prod).
- **Pinned Constant**: a row held at the top of its tab. Workspace constants are pinned per user on the server; `.env` constants have no row there, so their pins live on this device (`localStorage`). The pin button after the name pins and unpins; the row menu holds only Delete.

## Key files

| File | Role |
|---|---|
| `ManageOrgConstantsSettings.jsx` | The page. Wires the URL hook, the list and mutation hooks, environments, the modal and the delete flow. Mounted by `frontend/src/WorkspaceConstants/index.jsx`. |
| `hooks/useConstantsListQueryParams.ts` | Environment, tab, sort and source in the URL, seeded from `sessionStorage` on mount. |
| `hooks/useConstantsList.ts` | React Query list of the open view (key: environment, tab, sort, source, search, page). Derives `status`, clamps a page past the end, toasts a failed refetch. |
| `hooks/useConstantsMutations.ts` | Create, update, bulk delete, pin, unpin and reorder as mutations that invalidate `['constants']`. |
| `@/_hooks/useWorkspaceEnvironments.ts` | The workspace environments (`["environments", workspaceId]`), shared with the Database page. |
| `store/constantsListStore.ts` | Zustand store for UI state only: page, search, row selection. |
| `components/` | Table, controls (filter, sort), footer, selection bar, row menu, delete dialog, empty state, pin reorder. |
| `frontend/src/_ui/Header/HeaderEnvironmentSelect.tsx` | Binds the Rocket `EnvironmentSwitcher` to the header: a pill right of the search. The page fills it through `useHeaderEnvironmentSelect` (`_hooks/`, store `_stores/headerEnvironmentStore.ts`) and it is removed when the page unmounts. |
| `components/ConstantModal/` | Create and edit modal. `useConstantForm.ts` holds the form rules. |
| `helpers/` | `pinOrder.ts` (pin slots), `localPins.ts` (this device's `.env` pins), `pageWindow.ts`, `constants.ts` (masks, tooltip text), `errors.ts`, `constantType.ts`, `constantReference.ts`, `highlightMatch.ts`. |
| `frontend/src/_services/organization_constants_v2.service.ts` | v2 requests; types in `_services/types/organizationConstantsV2.types.ts`. |

## Invariants

- The URL is the source of truth for environment, tab, sort and source. On a plain visit the view saved in `sessionStorage` (per workspace) is copied into the URL once; after that only the URL is read. Page and search live in the store.
- Server state lives in React Query, UI state (page, search, selection) in Zustand. The list waits for the environments and for the licence (`featuresLoaded`), so a lapsed licence sends one request, to Development, not Production first.
- Rows stay on screen across a refetch of the same view (a write, sort, page or search change). A different environment or tab shows the skeleton: `placeholderData` keeps the previous rows only while environment and tab match, so one view's values never pass for another's. A failed refetch keeps the rows and toasts; the error state is for a view with nothing to show.
- Selection clears whenever the view key (environment, tab, sort, source, search, page) changes.
- Pins come from the list response: the server returns pinned rows first (`pinned`, `pin_position`) and the page reads the pinned ids from the loaded items. Workspace pins go through `POST /pins`, `PUT /pins/order` and `DELETE /pins/:id`; `.env` pins are kept in `localStorage` per user and workspace (`tj:constants-pins:<user>:<workspace>`) and sent as `local_pins` on every list call. They are read from storage when the request goes out, not part of the query key, so every pin write invalidates `['constants']`. A pin is the same in every Environment.
- Pin order: workspace pins, then `.env` pins. A drag stays inside its own group (`movePin` clamps it). `movePin` applies at once (optimistic cache write) and saves after, one save at a time (mutation `scope`) so the server ends on the last order; on failure it refetches and rethrows. The page toasts pin failures.
- Pins cover the loaded page only for ordering; reordering is off while a search or a source filter is active. A new pin lands where the active sort puts it.
- A Secret's value is never in the client. The list and detail APIs return `null` for it; the table shows a fixed mask and the edit field shows the mask as a placeholder, so the only Secret text the client holds is what the user types.
- The list is paged by the server (50 per page). `.env` rows are read-only: no edit, and they are never sent to bulk delete (they can still be selected to pin).
- Creating a constant opens the modal on the open tab's type and, once saved, switches to the tab of the type created.
- Without the multi-environment license the page passes `multiEnvironment={false}` to the modal: create and edit take one value, which the server writes to every environment. The header select stays (every edition but CE) and locks the environments the licence does not cover (`isEnvironmentLocked`, `_helpers/multiEnvLicense.js`); an `env` that is locked falls back to the default environment, or the first unlocked one (Development) when the default is locked.
- Every workspace constant is listed in every Environment. One with no value in the viewed Environment has `has_value: false` and shows "No value in <environment>" in place of the mask and the eye; Edit still works.

## Gotchas

- The redesigned header is on for `/workspace-constants` and `/database`, through `NEW_HEADER_PATHS` in `frontend/src/_ui/Layout/LayoutRouteWrapper.tsx` (matched on the end of the path, so keep page state in the query string). Other pages keep the old header. `/database` hides the search with `useHeaderSearchConfig({ hidden: true })`.
- The page height is `100vh` minus the header (`3rem`) and `--dynamic-margin-2` (the banner height set in `App.jsx`). A different header height needs a change in both the header and this calc.
- Search text comes from the header search store (`useHeaderSearchConfig`); the page clears it on unmount.
- A Rocket primitive imported from a `.ts` or `.tsx` file needs a `.d.ts` next to its `.jsx` (see `components/ui/Rocket/Button/Button.d.ts`). Some primitives have none yet.
- `ConstantModal` is lazy-loaded (`React.lazy`) and the create modal is mounted on first open only; once opened it stays mounted so it can animate out. The edit modal mounts when a constant is loaded for editing.
- The list sits in a `TabsContent` so each tab's `aria-controls` resolves. Rocket removes the panel's outline, so the panel has `tabIndex={-1}`; do not make it a tab stop.
- Radix returns focus only to a `DialogTrigger`. The Rocket `Dialog` returns focus to the element that was focused when it opened. Openers that lose focus first need to say where focus goes: the Edit button is disabled while the constant loads (the page passes `onCloseAutoFocus`), and the row menu closes before the delete dialog (the table hands over the menu button).
- Import services from their own file (`@/_services/app_environment.service`), not the `@/_services` barrel. `organization_constants_v2.service` is deliberately not in the barrel, so it stays in the page's chunk and out of the main bundle.
- The glossary terms above are in `UBIQUITOUS_LANGUAGE.md`.

## Related modules

- `frontend/src/_ui/Header` and `frontend/src/_ui/Layout`: the new header and the page shell.
- `frontend/src/modules/common/components/BaseManageOrgConstants`: older constants components; separate from this module.
