import { licenseService } from '@/_services';

let inFlight = null;
let latest = null;

// Callers asking at the same time share one /license/access request.
export const requestFeatureAccess = () =>
  (inFlight ??= licenseService
    .getFeatureAccess()
    .then((data) => {
      latest = data;
      return data;
    })
    .finally(() => {
      inFlight = null;
    }));

// For readers that only need a recent answer: reuses the last one instead of asking again.
export const recentFeatureAccess = () => (latest ? Promise.resolve(latest) : requestFeatureAccess());
