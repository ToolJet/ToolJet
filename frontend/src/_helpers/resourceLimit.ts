// Shape of the limit payloads from the license endpoints (workspaces, apps, workflows), all built by the server's
// `generatePayloadForLimits`. An unlimited plan only carries `canAddUnlimited: true`; EE passes `{}` until the fetch
// resolves and CE passes null.
export interface ResourceLimitPayload {
  canAddUnlimited?: boolean;
  current?: number;
  total?: number;
  percentage?: number | null;
}

export interface ResourceLimitOptions {
  // Workflow limits can be 0 (nothing may be created); workspaces and apps never are, so they leave this off.
  treatZeroTotalAsReached?: boolean;
}

export interface ResourceLimitState {
  isLimitReached: boolean;
  isLimitReaching: boolean;
  current: number | null;
  total: number | null;
  percentage: number | null;
}

const REACHING_PERCENTAGE = 90;
// Same small-plan rule the license banner and message generators use.
const ONE_SLOT_LEFT_MAX_TOTAL = 10;

const NO_LIMIT: ResourceLimitState = {
  isLimitReached: false,
  isLimitReaching: false,
  current: null,
  total: null,
  percentage: null,
};

// The flags are mutually exclusive: at the limit only `isLimitReached` is true, so callers can pick one message
// without checking order.
export function getResourceLimitState(
  limit?: ResourceLimitPayload | null,
  { treatZeroTotalAsReached = false }: ResourceLimitOptions = {}
): ResourceLimitState {
  if (!limit || limit.canAddUnlimited || typeof limit.total !== 'number' || typeof limit.current !== 'number') {
    return NO_LIMIT;
  }

  const { current, total } = limit;
  // Server sends percentage null (NaN/Infinity in JSON) when total is 0.
  const percentage = typeof limit.percentage === 'number' ? limit.percentage : null;

  const isLimitReached = total === 0 ? treatZeroTotalAsReached : current >= total;
  const isLimitReaching =
    !isLimitReached &&
    ((percentage !== null && percentage >= REACHING_PERCENTAGE) ||
      (total <= ONE_SLOT_LEFT_MAX_TOTAL && current === total - 1));

  return { isLimitReached, isLimitReaching, current, total, percentage };
}
