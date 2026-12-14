// The ToolJet mobile app adds "ToolJetApp" to its WebView user agent; unlike ?layout=mobile, it survives every navigation.
export const isToolJetMobileApp = (userAgent) => /\bToolJetApp\//.test(userAgent ?? '');

export const isForcedMobileViewer = ({ search, userAgent }) =>
  isToolJetMobileApp(userAgent) || new URLSearchParams(search).get('layout') === 'mobile';
