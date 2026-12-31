// Validate again when opening an email. Query parameters can change after issuance.
export function recoverySlug(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]+$/.test(value) ? value : null;
}

export function recoveryRedirect(value, appSlug) {
  if (
    typeof value === 'string' &&
    /^\/applications\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*\/?(?:[?#][^\\\s]*)?$/.test(value)
  ) {
    return value;
  }
  return recoverySlug(appSlug) ? `/applications/${appSlug}` : null;
}
