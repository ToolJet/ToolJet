// The plain released-app viewer: not the editor, and no version, environment or snapshot preview in the URL.
// Embedded modules read it to load their released version when they carry no pin (see getModuleVersionData).
export const isReleasedAppView = (mode, previewParams = {}) =>
  mode !== 'edit' && !previewParams.version && !previewParams.env && !previewParams.snapshot;
