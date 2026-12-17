// Allowed URL schemes for user-bound hrefs / iframe src / "open webpage" targets. Same allowlist
// DOMPurify uses: a scheme-carrying value that isn't in the list (javascript:, data:, vbscript:)
// runs script when placed in href/src, so it is rejected and replaced with ''. Relative URLs,
// anchors and path/query-only values match the no-scheme branches and pass.
const IS_ALLOWED_URI = /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp):|[^a-z]|[a-z+.-]+(?:[^a-z+.:-]|$))/i;

export const sanitizeUrl = (url) => {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  // Strip whitespace/control chars attackers use to split a scheme ("java\tscript:"); \s covers the
  // non-breaking space too.
  // eslint-disable-next-line no-control-regex
  const probe = trimmed.replace(/[\s\x00-\x1f]+/g, '');
  return IS_ALLOWED_URI.test(probe) ? trimmed : '';
};
