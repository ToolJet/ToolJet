import { FeatureConfig } from '@modules/app/types';
import { AUDIT_CATALOG, AuditAction } from './catalog';
import { capturesBefore } from './request-utils';

/**
 * Problems that would make an audited route silently write nothing or write the wrong thing.
 * Empty means every listed feature has a usable spec. Run in CI so coverage can't slip.
 */
export function findAuditSpecProblems(
  features: Record<string, FeatureConfig>,
  auditedFeatureKeys: string[],
  // Registered adapter keys (an adapter's `key`, else its target type).
  adapterKeys: string[]
): string[] {
  const problems: string[] = [];
  for (const key of auditedFeatureKeys) {
    const spec = features[key]?.audit;
    if (!spec) {
      problems.push(`${key}: no audit spec (add one, or { skip: reason })`);
      continue;
    }
    if ('skip' in spec) continue;
    if (!features[key].skipAuditLogs) {
      problems.push(`${key}: audit spec without skipAuditLogs writes both tables`);
    }

    const entry = AUDIT_CATALOG[spec.action as AuditAction];
    if (!entry) {
      problems.push(`${key}: action "${spec.action}" is not in AUDIT_CATALOG`);
      continue;
    }
    if (entry.target !== spec.target.type) {
      problems.push(`${key}: target "${spec.target.type}" does not match catalogue target "${entry.target}"`);
    }
    const adapterKey = spec.subject ?? spec.target.type;
    if (!adapterKeys.includes(adapterKey)) {
      problems.push(`${key}: no audit subject adapter for "${adapterKey}"`);
    }
    if (spec.bulk && !spec.action.endsWith('.created') && !spec.bulk.before) {
      problems.push(`${key}: a bulk change needs bulk.before to snapshot each item`);
    }
    if (spec.bulk?.before && !(spec.bulk.maxItems > 0)) {
      problems.push(`${key}: bulk.before needs bulk.maxItems, the route's array limit`);
    }
    if (spec.after === 'reload' && !capturesBefore(spec)) {
      problems.push(`${key}: after "reload" needs a before snapshot to know which target to read again`);
    }
  }
  return problems;
}
