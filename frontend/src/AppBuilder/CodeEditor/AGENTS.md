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
- Read values without invoking actions. Secret and server-side references use masked display values.
- The Run button uses the query runner's confirmation flow. Queries without that setting require an inline confirmation before execution.

## Binding warnings

- `extensions/rules/warnings.ts` checks definition keys, exposed runtime keys and action signatures without evaluating code. `extensions/lateComponentKeys.ts` lists widget values that appear after an interaction.
- One Warning and every eligible Error can be underlined in a field. The preview can show the other diagnostics under **+N more**.
- `extensions/warningPreferences.ts` keeps the switch browser-wide and ignores app-specific. An entity ignore uses the component or query ID so it survives a rename. The Runtime Debugger toolbar reads these preferences without adding diagnostic logs.
- The second wave uses the cached RunJS, transformation and event setter index in `extensions/variableWrites.ts`. Keep it disabled until the Cloud rollout meets the gate in the design spec.
