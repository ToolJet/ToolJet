# Data Sources dashboard

- The app-level QueryClient owns the list cache. The paged and expanded-folder queries share the `dataSourcesV2` invalidation prefix and have distinct entries. The key includes workspace, user, authorization revision, branch, folder, normalized search, and pagination where applicable. Use the existing QueryClient freshness defaults.
- Reset pagination, expansion, and selection when the list scope changes. Only rows from the currently requested page are actionable. Inline folder expansion keeps the root or search view mounted and requests just that folder's children. A standalone folder query needs only the folder list request.
- Row dialogs and cached bulk-action labels belong to the current workspace, user, and branch. A forced branch switch happens before the dialog opens; a delete confirmation closes if the branch then changes.
