// Saved query decides, never the body: an anonymous caller could pin a web worker (WF-NEW-01).
export function triggerRunsSync(input: {
  savedQueryOptions?: { syncExecution?: boolean } | null;
  hasSavedQuery: boolean;
  requestedSync?: boolean;
  signedIn: boolean;
}): boolean {
  if (input.hasSavedQuery) return input.savedQueryOptions?.syncExecution ?? true;
  return input.signedIn ? (input.requestedSync ?? false) : false;
}
