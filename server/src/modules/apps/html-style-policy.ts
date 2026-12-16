/**
 * Apps created from now on render HTML content without <style> tags: their versions' globalSettings carry
 * `stripHtmlStyleTags: true`, which the App Builder reads when it sanitises HTML. Settings without the key
 * belong to an app created before, which keeps its styles. The key travels with exports and Git sync, so an
 * app keeps its behaviour wherever it is imported.
 */
type GlobalSettings = Record<string, unknown> | null | undefined;

/** Settings for a version of a newly created app (blank, module or template). */
export const withNewAppHtmlStylePolicy = <T extends GlobalSettings>(settings: T) => ({
  ...(settings ?? {}),
  stripHtmlStyleTags: true,
});

/** Merged settings for an update: once an app strips <style>, an update cannot turn that off. */
export const keepHtmlStylePolicy = (previous: GlobalSettings, next: Record<string, unknown>) =>
  previous?.stripHtmlStyleTags === true ? { ...next, stripHtmlStyleTags: true } : next;
