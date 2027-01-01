# CodeHinter

CodeHinter owns the suggestion list and preview card for binding fields and query code editors. See the CodeHinter section in `/UBIQUITOUS_LANGUAGE.md` for the domain terms.

## Key files

| File | Role |
|---|---|
| `extensions/index.ts` | Shared `useCodeHinterExtensions` hook. Add editor features here so both layouts get them. |
| `SingleLineCodeEditor.jsx`, `MultiLineCodeEditor.jsx` | Editor layout, keyboard handling, and pop-out behavior. |
| `autocompleteExtensionConfig.js` | Existing suggestion sources shared by the hook. |
| `codeEditorDocument.js` | Document context and tooltip extensions for editors opened in a separate tab. |
| `PreviewBox.jsx` | Renders the preview card. |

## Invariants

- Read runtime values through `getResolvedState()` or the existing `resolveReferences` and `resolveCode` path. Keep evaluation in that path.
- Keep extension arrays and callbacks stable across renders. Use `useStableCallback` when a CodeMirror callback needs fresh context.
- Call `strictMode.isStrict?.()` with the optional call because the Community Edition can load an empty module.
- Keep workflow suggestions on their existing path through the workflow store. Keep `TJDBHinter` independent of the shared hook.

## Phase 1 editor extensions

- `extensions/bindings.ts` and `extensions/references.ts` parse field text and locate references without evaluating the code.
- `extensions/fieldContext.ts` and `extensions/runRules.ts` read the field's scope and check references. Diagnostic checks begin on first focus and run on that field alone.
- `extensions/suggestions.ts`, `extensions/hoverCard.tsx`, and `extensions/argumentHints.ts` provide the editor's suggestion list and tooltips.
- `rootsFor` in `extensions/references.ts` is the one table of names a field can read. A Query Library query (`rootKind: 'libraryQuery'`, set from `isQueryLibraryMode`) reads `LIBRARY_SCOPE` (`_utils/libraryScope.js`, shared with Add to library) plus `input`, `parameters` and `secrets`. App state there is the `outside-library-scope` Error, and every other reference rule skips it.
- Read values without invoking actions. Secret and server-side references use masked display values.
- The preview card resolves again when a query its field reads changes, so a run started from its own "Run <query>" button shows the new value. A Warning with no underline gets its message and fix from the hover card (`hiddenWarningAt` in `extensions/diagnostics.ts`).
- `extensions/lateComponentKeys.ts` lists keys widgets publish without declaring them. `extensions/__tests__/lateComponentKeysDrift.spec.jsx` mounts every registered widget and fails when one publishes a key that is in neither its definition nor this list: add the key there, or declare it in the definition.
- Argument names in hints come from the definition param's `argName`, else its `handle`; a param with no handle, or one named after its own action, reads `value`. `signatures.spec.ts` fails on an unreadable name. Add `argName` / `jsType` / `optional` notes to a definition, never rename a `handle` (saved events store it).
- The Run button uses the query runner's confirmation flow. Queries without that setting require an inline confirmation before execution.

## Binding warnings

- `extensions/rules/warnings.ts` checks definition keys, exposed runtime keys and action signatures without evaluating code. `extensions/lateComponentKeys.ts` lists widget values that appear after an interaction.
- One Warning and every eligible Error can be underlined in a field. The preview can show the other diagnostics under **+N more**.
- `extensions/warningPreferences.ts` keeps the switch browser-wide and ignores app-specific. An entity ignore uses the component or query ID so it survives a rename. The Runtime Debugger toolbar reads these preferences without adding diagnostic logs.
- The second wave uses the cached RunJS, transformation and event setter index in `extensions/variableWrites.ts`. Keep it disabled until the Cloud rollout meets the gate in the design spec.

## Look ("Type marks")

Every suggestion row, info pane, hover card and preview card leads with a type mark: a tinted 18px square with a masked icon (text green, number blue, true/false violet, action amber, entity brand tint, empty dashed).

- Marks are CSS only: icons are `--codehinter-icon-*` data URIs in `styles.scss`, painted with `mask` so they take token colours. Render one with `markElement` (CodeMirror DOM, `extensions/suggestions.ts`) or `Mark` (React, `PreviewButtons.tsx`); the words beside them come from `KIND_WORDS` (`extensions/values.ts`). Never hardcode a colour or add an icon package for these.
- Names are monospace, kinds and descriptions sans. Surfaces are radius 10 with `--elevation-400-box-shadow`.
- Popups mount in a `.codehinter-popups` host on `<body>` (`codeEditorDocument.js`) that carries `dark-theme` while the editor's theme is dark. `<body>` has no `dark-theme` in the App Builder, so a popup mounted elsewhere keeps light tokens.
- A custom `positionInfo` must return a `style` offset as well as a class, or the info pane stays parked off-screen. The pane opens right of the list when the window has room, else left.
- The compact preview card's Overlay has `transition: false`: with the fade, a card hidden and shown again keeps `opacity: 0`.
- The legacy list rules above the new block in `styles.scss` use `!important`; the new list styles have to as well.

## Hover card value tree

The hover card lists a value's fields as a tree (`extensions/ValueTree.tsx`): a row holding an object or a list opens in place on click, to any depth.

- What is open is component state, so every newly opened card starts closed. Do not persist it.
- A level shows 6 rows, then "and N more", which shows the rest of that level (up to 100).
- The rows scroll inside a fixed maximum height; the header and Open in Inspector stay put. The card widens one step per open level (`--codehinter-tree-depth`) up to the cap in `styles.scss`.
- A query's card leads with `data`. Hovering a later segment opens the card at that segment.
- Rows inside a secret path are masked through `isSecretPath`, the same check the card itself uses.
- A click must not take focus from the editor (`onMouseDown` prevents it); the keyboard reaches the tree with Tab, then arrow keys.
- The suggestion list's info pane stays read-only: it follows the keyboard selection.
