// Plain keys in their own file so callers that only invalidate don't import the services behind the query options.
export const DATA_SOURCES_QUERY_KEY = ['dataSourcesV2'];

// Every data source on the branch, from the legacy unpaginated endpoint (the v2 list only returns a page).
// Kept off the `dataSourcesV2` prefix so lookups over the list cache only ever see v2 responses.
export const ALL_DATA_SOURCES_QUERY_KEY = ['dataSourcesAllLegacy'];
