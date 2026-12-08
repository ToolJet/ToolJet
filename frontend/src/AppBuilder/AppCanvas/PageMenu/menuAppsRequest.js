import { appsService } from '@/_services';

// How long a finished request is reused. Long enough for everything that asks during one app
// load (desktop menu, mobile menu, the All apps popup) to share one request; short enough that
// opening an app again, even without a full page reload, asks the server again and so picks up
// releases, renames, folder moves and access changes.
export const MENU_APPS_REUSE_MS = 5000;

let cached = null; // { key, promise, settledAt }

/**
 * Released apps for the "All apps" nav item of app `appId`. Without `slug` (editor and preview):
 * those the signed-in user can open, plus the public ones. With the app's `slug` (its released
 * link): the same for a signed-in member of its workspace, and its workspace's public apps for
 * anyone else. Concurrent and back-to-back calls for the same list share one request; a failed
 * request is not reused, so the next call retries.
 */
export const fetchMenuApps = (appId, { now = Date.now, slug } = {}) => {
  const key = slug ? `slug:${slug}` : `app:${appId}`;
  const reusable =
    cached && cached.key === key && (cached.settledAt === null || now() - cached.settledAt < MENU_APPS_REUSE_MS);
  if (reusable) return cached.promise;

  const entry = { key, settledAt: null };
  entry.promise = appsService
    .getMenuApps(slug)
    .then((response) => {
      entry.settledAt = now();
      return response?.apps ?? [];
    })
    .catch(() => {
      if (cached === entry) cached = null;
      return [];
    });
  cached = entry;
  return entry.promise;
};

/** Test seam: forget the shared request. */
export const resetMenuAppsRequest = () => {
  cached = null;
};
