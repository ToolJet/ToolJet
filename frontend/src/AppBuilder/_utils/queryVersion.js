// The version a query belongs to, which is what the builder routes take: a query of an embedded module belongs to
// the module's version, not the host app's.
export const getQueryVersionId = (state, moduleId = 'canvas') =>
  moduleId === 'canvas' ? state.currentVersionId : state.appStore.modules[moduleId]?.app?.currentVersionId;
