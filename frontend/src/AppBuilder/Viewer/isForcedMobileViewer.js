// The ToolJet mobile app adds "ToolJetApp/<version>" to its user agent. It stays on all pages, but ?layout=mobile does not.
export const isToolJetMobileApp = (userAgent) => /\bToolJetApp\//.test(userAgent ?? '');

export const isForcedMobileViewer = ({ search, userAgent }) =>
  isToolJetMobileApp(userAgent) || new URLSearchParams(search).get('layout') === 'mobile';
