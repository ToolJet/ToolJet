# App Builder license gating

What each paid App Builder feature does when the plan includes it, when a valid paid plan leaves it
out, when the license expires, and after renewal. An expired license makes the server apply the
Free plan terms. Data saved while the feature was licensed is never deleted.

## License keys

The specs switch licenses with `cy.apiUpdateLicense(<type>)`, reading `Cypress.env("license_keys")`:

| Key | Meaning |
|---|---|
| `valid` | Paid Enterprise, every App Builder feature on |
| `expired` | Same terms, past expiry |
| `appBuilderFeaturesNotIncluded` | Valid paid key whose plan leaves out page groups, app title/logo, canvas header/footer, permissions, JS libraries, custom styles/themes, modules, app history, version review |
| `pageLimits` | Valid paid key: 3 pages and 2 page groups per app |

`appBuilderFeaturesNotIncluded` and `pageLimits` are new key types. CI's `license_keys` needs them before these specs run there.

## Behavior covered

| Feature | Not included / expired | Data saved while licensed | Renewal | Spec |
|---|---|---|---|---|
| Page groups (folders) | Groups withheld from editor, preview and released app; their pages shown at top level. "Add nav group" disabled with upgrade tooltip. Creating a group saves a normal page; deleting a group returns 500 "Page not deleted" | Groups and page membership kept | Groups come back with their pages | `pageGroups.cy.js` |
| Pages per app | 451 "You have reached your limit for number of pages." past the limit (Free plan: 20). "New page" disabled with tooltip | Apps over the limit keep every page | Adding pages works again | `pageLimits.cy.js` |
| Page groups per app | 451 "You have reached your limit for number of page groups." past the limit. "Add nav group" disabled with tooltip | — | — | `pageLimits.cy.js` |
| Hide app title / logo | Title and logo always shown; switches forced on and disabled | Saved hide settings kept | Hide settings apply again | `appHeaderAndCanvasHeader.cy.js` |
| Canvas page header / footer | Editor switches disabled | Header and footer turned on earlier **keep rendering** | — | `appHeaderAndCanvasHeader.cy.js` |
| Page permissions | **Restriction not applied**: restricted pages served to every user. Permission API returns 451 (can't read, change or remove). "Page permission" disabled with tooltip | Permission rows kept | Restriction applies again | `granularPermissions.cy.js` |
| Query / component permissions | Permission API returns 451 | Kept | — | `granularPermissions.cy.js` |
| Custom styles (workspace CSS) | `/api/custom-styles/app` returns 451, so released apps get no custom CSS. Saving returns 451. Settings page shows upgrade modal and banner, Save disabled | CSS kept | CSS served again | `customStylesAndThemes.cy.js` |
| Custom themes | Creating a theme returns 451; "Create new theme" disabled | — | Button enabled again | `customStylesAndThemes.cy.js` |
| JS libraries | Libraries sidebar entry hidden | **Libraries still sent to editor, preview and released app** (CE strips them) | — | `jsLibraries.cy.js` |
| Modules | Creating returns 451; opening a module redirects to `/error/restricted` | Modules kept | Modules open again | `modules.cy.js` |
| Multi-environment / promote | Promote returns 400 "You do not have permissions to perform this action"; release works straight from development (paid plans require promotion to production first) | Released versions keep serving | — | `releaseHistoryAndReview.cy.js`, `paidPlanTestcases/multiEnvironment.cy.js` |
| App history | History API returns 451; sidebar entry becomes an upsell (`left-sidebar-app-history-available-on-pro-and-above-button`) | History kept (nothing recorded while expired) | History API works again | `releaseHistoryAndReview.cy.js` |
| Version compare / review | Diff API returns 451 | Reviews kept | Diff works again | `releaseHistoryAndReview.cy.js` |

Not automated here: Git sync (needs a git remote), multiplayer cursors, custom component libraries, and module
instances rendering inside apps (they render dimmed in the editor and nothing in the released app after expiry).
