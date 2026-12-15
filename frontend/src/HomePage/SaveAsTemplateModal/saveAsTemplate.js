// Pure helpers for the Save as template modal.

export const versionLabel = (version) => version.displayName || version.display_name || version.name;

/** The version open in the editor, else the released one, else the app's current version, else the latest. */
export function pickDefaultVersionId(versions, currentVersionId) {
  if (!versions?.length) return undefined;
  const open = versions.find((v) => v.isCurrentEditingVersion);
  const released = versions.find((v) => v.isReleased || v.is_released);
  const current = versions.find((v) => v.id === currentVersionId);
  return (open ?? released ?? current ?? versions[versions.length - 1]).id;
}

export const manageableTemplates = (rows) => rows.filter((row) => row.can_manage);

export function buildSavePayload({ mode, appId, versionId, name, description, includeTjdb, visibility }) {
  const trimmedDescription = description?.trim();
  return {
    app_id: appId,
    version_id: versionId,
    name: name.trim(),
    // The update form starts from the saved description, so a blank one is the user clearing it; the server keeps
    // the old text when the field is missing
    ...(mode === 'update'
      ? { description: trimmedDescription ?? '' }
      : trimmedDescription && { description: trimmedDescription }),
    // Scope is fixed when a template is created, so mentions and links keep working after an update
    ...(mode === 'new' && { visibility }),
    include_tjdb_schema: includeTjdb,
  };
}
