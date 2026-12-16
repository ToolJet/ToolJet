/*
  URL checks for App Builder navigation sinks (link hrefs, window.open, iframe src).

  A blocklist of active-content schemes rather than an http(s) allowlist: saved apps legitimately
  link to relative paths, mailto:/tel: and custom app schemes (slack://, ms-teams:, ...), and those
  must keep working.
*/

// Browsers ignore ASCII tab/newline anywhere in a URL and leading C0 controls and spaces, so
// remove them before reading the scheme.
// eslint-disable-next-line no-control-regex
const IGNORED_URL_CHARS = /[\u0000- \u007f]/g;
const SCHEME = /^([a-z][a-z0-9+.-]*):/i;

const NAVIGATION_BLOCKED = new Set(['javascript', 'vbscript', 'data']);
// A data: document in a frame gets an opaque origin, so frames keep data: URLs.
const FRAME_BLOCKED = new Set(['javascript', 'vbscript']);

const schemeOf = (url) => {
  if (url == null) return null;
  // React and window.open stringify whatever they get (an array from query data, say), so check that string.
  const match = String(url).replace(IGNORED_URL_CHARS, '').match(SCHEME);
  return match ? match[1].toLowerCase() : null;
};

/** True when navigating to `url` would execute content in the current origin. */
export const isActiveContentUrl = (url) => NAVIGATION_BLOCKED.has(schemeOf(url));

/** The URL to put in an anchor's href or pass to window.open, or undefined when it isn't safe. */
export const safeHref = (url) => (isActiveContentUrl(url) ? undefined : url);

/** The URL to load in an iframe; script schemes are replaced with about:blank. */
export const safeFrameSrc = (url) => (FRAME_BLOCKED.has(schemeOf(url)) ? 'about:blank' : url);
