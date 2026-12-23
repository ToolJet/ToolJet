import { SqlParams } from '@modules/apps/dashboard/sql-params';
import { DRAFT_SENTINEL, WORKFLOW_CURRENT_BRANCH_SENTINEL } from '@modules/versions/ref-sentinels';
import { pinIsDraftSentinel } from '@modules/versions/workflow-ref.util';

export type WorkflowPinKind = 'version' | 'draft' | 'released-floating';

export interface ResolvedWorkflowPin {
  kind: WorkflowPinKind;
  // The version name; for a floating pin the released version's name, null while nothing is released.
  name: string | null;
}

// A default-branch saved version a named pin can match (see `findWorkflowVersionsForPins`).
export interface WorkflowVersionRow {
  id: string;
  name: string;
  status: string;
}

// An empty pin and the two sentinels do not name a version: they follow the released one.
export function isFloatingPin(pin: string): boolean {
  return !pin || pinIsDraftSentinel(pin);
}

// Resolves each distinct stored pin the way a query run does (`resolveWorkflowRef`): a name matches a default-branch
// version, published before draft. A name that matches nothing is still a use of that name.
export function resolveWorkflowPins(
  pins: string[],
  versions: WorkflowVersionRow[],
  releasedName: string | null
): Map<string, ResolvedWorkflowPin> {
  const byPin = new Map<string, ResolvedWorkflowPin>();
  for (const pin of pins) {
    if (isFloatingPin(pin)) {
      byPin.set(pin, { kind: 'released-floating', name: releasedName });
      continue;
    }
    const named = versions.filter((v) => v.name === pin);
    const kind = named.some((v) => v.status === 'PUBLISHED') || !named.length ? 'version' : 'draft';
    byPin.set(pin, { kind, name: pin });
  }
  return byPin;
}

// Floating pins and named pins use the same rules as resolveWorkflowPins.
export function workflowPinResolutionSql(
  params: SqlParams,
  scope: { workflowId: string; defaultBranchId: string; currentVersionId: string | null },
  version?: string
) {
  const workflowId = params.add(scope.workflowId);
  const defaultBranch = params.add(scope.defaultBranchId);
  const currentVersion = params.add(scope.currentVersionId);
  const floating = `pins.pin IN ('', ${params.add(DRAFT_SENTINEL)}, ${params.add(WORKFLOW_CURRENT_BRANCH_SENTINEL)})`;
  return {
    sql: `SELECT pin, version_kind, version_name, version_name AS option_key, NULL::text AS reference_id,
                 COALESCE(version_name = released_name, FALSE) AS released
          FROM (
            SELECT pins.pin,
                   CASE WHEN ${floating} THEN 'released-floating'
                        WHEN v.named > 0 AND v.published IS NOT TRUE THEN 'draft' ELSE 'version' END AS version_kind,
                   CASE WHEN ${floating} THEN released.name ELSE pins.pin END AS version_name,
                   released.name AS released_name
            FROM (SELECT DISTINCT pin FROM uses) pins
            LEFT JOIN app_versions released ON released.id = ${currentVersion}
            LEFT JOIN LATERAL (
              SELECT COUNT(*) AS named, bool_or(status = 'PUBLISHED') AS published FROM app_versions v
              WHERE v.app_id = ${workflowId} AND v.branch_id = ${defaultBranch} AND v.is_stub = false
                AND v.version_type = 'version' AND v.name = pins.pin AND NOT (${floating})
            ) v ON TRUE
          ) resolved_pins`,
    matches: version ? `p.version_name = ${params.add(version)}` : 'TRUE',
  };
}
