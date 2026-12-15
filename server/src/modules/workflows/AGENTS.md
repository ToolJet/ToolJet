# workflows module

Workflows are visual automations: a graph of nodes/edges stored as an app-version definition. A workflow IS an App with `type = APP_TYPES.WORKFLOW` (`@modules/apps/constants`), so it reuses app versioning, environments, permissions, and git-sync. Executions run as BullMQ jobs in an `isolated-vm` JS sandbox (or nsjail-sandboxed Python), node by node, persisting per-node results. EE-only feature: every CE service here is a `Method not implemented.` stub; real logic lives in `server/ee/workflows/` via `getImportPath()` inheritance.

## Domain terms
- **Trigger** — how an execution starts: `WORKFLOW_TRIGGER_TYPE` = `manual` | `schedule` | `webhook` (`types/index.ts`). Carried in job `ExecutionMetadata.triggeredBy`.
- **Event** — execution *lifecycle* progress, distinct from trigger: `WORKFLOW_EXECUTION_STATUS` = `triggered/running/completed/error/terminated` (`constants/index.ts`), emitted via `job.updateProgress` and streamed to clients over SSE by `WorkflowStreamService` (BullMQ QueueEvents / Redis pub-sub).
- **Execution** — `WorkflowExecution` entity (`@entities/workflow_execution.entity.ts`): one run of an app version; `executed` bool, `status` string, JSON `logs`, `startNodeId`, executing user. DB `status` stores `success/failure/terminated`; frontend wants `completed/failed/terminated` — mapped by `mapDbStatusToDisplayState` (`constants/queue-config.ts`).
- **Execution Node / Edge** — `WorkflowExecutionNode` / `WorkflowExecutionEdge`: per-run snapshot of each graph node (definition, `idOnWorkflowDefinition`, `executed`, `result`, `state`).
- **Bundle** — `WorkflowBundle` entity: compiled dependency bundle per app version. `language` js|python, deps as JSON string (js) or requirements.txt text (python), `bundleBinary` bytea (`bundleContent` deprecated), `status`: `none | building | ready | failed`.
- **Response Node** — terminal node that writes the HTTP response for webhook-triggered runs (custom status code, may be fx-evaluated); `processResponseNode` + `buildResponseNodeMetadata` in the executions service.

## Key files (CE path; EE twin under `server/ee/workflows/` unless noted)
| Concern | File |
|---|---|
| Execution engine | `services/workflow-executions.service.ts` (EE ~2.4k lines: isolate setup, node processors, audit logs) |
| Execution worker | `processors/workflow-execution.processor.ts` (BullMQ `WorkerHost`, `WORKFLOW_CONCURRENCY`) |
| Enqueue/terminate | `services/workflow-execution-queue.service.ts`, `services/workflow-termination-registry.ts` |
| Exec API | `controllers/workflow-executions.controller.ts` (`workflow_executions`), `controllers/workflows.controller.ts` (`workflows`) |
| Live status SSE | `services/workflow-stream.service.ts` |
| Schedules | `services/workflow-schedules.service.ts` (CRUD), `services/workflow-scheduler.service.ts` (BullMQ `upsertJobScheduler`/`removeJobScheduler`), `processors/workflow-schedule.processor.ts`, `services/schedule-bootstrap.service.ts`, `controllers/workflow-schedules.controller.ts`, entity `workflow_schedule.entity.ts` |
| Webhooks | `controllers/workflow-webhooks.controller.ts` (`v2 webhooks/workflows/:id/trigger`, throttled), `services/workflow-webhooks.service.ts`, EE-only `guards/workflow-trigger-auth.guard.ts` |
| Bundles (JS) | `services/bundle-generation.service.ts` (npm ci + esbuild), `services/npm-registry.service.ts`, `services/bundle-service.factory.ts` |
| Bundles/exec (Python) | `services/python-bundle-generation.service.ts`, `services/pypi-registry.service.ts`, `services/python-executor.service.ts`, `services/security-mode-detector.service.ts`, EE `nsjail/*.cfg` |
| Bundle API | `controllers/workflow-bundles.controller.ts`, `dto/workflow-bundle.dto.ts` |
| Config | `constants/index.ts` (queue/job names, statuses), `constants/queue-config.ts` (priority, retries, timeout, concurrency), `types/index.ts` |
| Access | `guards/workflow-access.guard.ts`, `ability/app/`, `constants/feature.ts` (`FEATURE_KEY`) |
| External API v2 | `controllers/workflows.controller.v2.ts` (create only), `constants/audit-actions.ts` (`workflow.*`); the other routes live in `apps` and `import-export-resources` |
| Misc | `listeners/app-actions.listener.ts` (app.deleted / maintenance-toggled → schedule cleanup — also emitted by `platform-git-sync`'s orphan-pull delete, not just `AppsService.delete`), `services/agent-node.service.ts` (AI agent node), `services/workflow-version.util.service.ts` |

## Edition split
- CE = interface stubs (services throw `Method not implemented.`); controllers/DI wiring live in CE `module.ts`, implementations resolved from `ee/workflows` via `SubModule.getProviders`. Never import `@ee` from CE.
- Per-endpoint gating: `@InitFeature(FEATURE_KEY.*)` + `FeatureAbilityFactory`. License limits: `LICENSE_FIELD.WORKFLOWS` (`@modules/licensing/constants`) — execution/count limits, plus multi-env checks (schedules/webhooks force development env when multi-env unlicensed).
- EE-only extras: `workflow-trigger-auth.guard.ts`, nsjail configs.

## Invariants & gotchas
- Two queues, module-owned (NOT background-processor): `workflow-schedule-queue` and `workflow-execution-queue`. Processors + `ScheduleBootstrapService` register only when `process.env.WORKER === 'true'` and `isMainImport` — an HTTP-only instance enqueues but never executes.
- Priority: manual/webhook 0, scheduled 1; retries default 0 attempts (`WORKFLOW_JOB_RETRY_CONFIG`).
- Timeout: `WORKFLOW_TIMEOUT_SECONDS` env (default 60s), checked cooperatively between nodes (`stopCheck`) — timeout/termination logged as `failure`, then execution status set to `failure`/`terminated`. `WorkflowTerminationError` (`types/index.ts`) marks user-initiated kills so the processor skips job-completion and cleans up isolates.
- Bundle lifecycle: `none → building → ready | failed` (`error` column holds failure reason). JS build = `npm install --package-lock-only` → `npm ci --production --ignore-scripts` → esbuild; `findExistingBundle` (dep-hash reuse) is stubbed — always returns null, every build is fresh. Isolate memory capped by `WORKFLOW_JS_MEMORY_LIMIT_MB` (default 20).
- Python: nsjail sandbox mandatory when detected (`SecurityModeDetectorService`; no silent fallback — bypass only via explicit env opt-in or nsjail absent).
- Schedules are BullMQ job schedulers keyed by schedule id; DB (`workflow_schedules`) is source of truth, reconciled on worker boot by `ScheduleBootstrapService`. Cron validated with `cron-validator`.
- Job payload carries a serialized `WorkflowExecution` + dto; default params come from `appVersion.definition.defaultParams` merged with call params at process time.
- Webhook endpoint is versioned (`version: '2'`) and throttled via `WEBHOOK_THROTTLE_TTL`/`WEBHOOK_THROTTLE_LIMIT`. The limit comes from route metadata (`webhookThrottleLimit`/`webhookThrottleTtl` in `constants/queue-config.ts`), not from the module's `ThrottlerModule`: several modules register a global `ThrottlerModule`, and a guard can resolve another module's options.
- **Webhook enablement is version state, not app state.** It lives on `app_versions.workflow_enabled`, not `apps.workflow_enabled` — so it is branch-scoped and travels through git with the version. `apps.workflow_enabled` is kept for the previous release: `propagate_workflow_enabled()` copies the default branch's value into it for this release. Read it only as the fallback for a version row that is still NULL (not yet backfilled), as `webhook.guard.ts` does. A write lands on the branch's draft and Postgres triggers fan it across that branch's other version rows, published ones included — which is what keeps an already-published version triggerable after the flip. `workflow_api_token` is the opposite: app-level, and deliberately excluded from git so each workspace keeps its own.
- **A pull or PR merge can turn a webhook on.** Enable it on a feature branch, merge, and the default branch's endpoint goes live. Accepted and intended — not a bug to guard.
- Enablement can only be toggled on a **feature** branch when multi-branching is on (`blockedFields`); single-branch and git-off workspaces toggle it directly.
- Triggering a DRAFT or feature-branch version is allowed — the restriction was only ever two frontend lines. The environment gate still applies: a draft sits at development priority, so `?environment=production` is rejected.
- `WorkflowWebhooksService.updateWorkflow` writes the **version row** (feature branch → that branch's BRANCH row, otherwise the default-branch draft). Only the token backfill still writes `apps`.

## External API v2 (Workflows)

`/api/v2/ext/workspaces/:workspaceIdentifier/workflows[/import | /:workflowIdentifier[/export]]`. Rules shared
with every v2 resource are in `external-apis/AGENTS.md`; workflow-specific ones:
- **Three controllers, because the dashboard's routes span three modules** (one controller = one URL prefix +
  one `@InitModule`): create → `WORKFLOWS` (`POST /workflows`, the dashboard's `WorkflowsController.create`);
  list/get/PATCH/DELETE → `APP` (`apps/app-workflows.controller.v2.ts`; the dashboard lists, renames, moves and
  deletes workflows through `/apps`); import/export → `IMPORT_EXPORT_RESOURCES` (`resources.controller.v2.ts`,
  `@V2AppType(WORKFLOW)`).
- **Guards**: `ExternalApiAuthGuard`, `ExternalApiWorkspaceGuard`, `V2AppGuard` (`@V2AppType(WORKFLOW)`,
  resolves `:workflowIdentifier` into `tj_app`, 404 when a PAT owner can't view it), then the module's
  `FeatureAbilityGuard`. Create runs `WorkflowCountGuard` and import `ResourceCountGuard`, both reading
  `tj_workspace` and wrapped in `asV2WorkflowLicence` (`external-apis/helpers/v2-workflow-licence.ts`): 451
  when workflows aren't in the licence (the dashboard keeps its 404) and at the workspace or instance limit.
- **Licence**: the dashboard's only workflow licence checks are those count guards, so list/get/PATCH/DELETE/export
  have none beyond `LICENSE_FIELD.EXTERNAL_API`. No `FeatureGuard`: `LICENSE_FIELD.WORKFLOWS` always resolves to
  an object, so it would gate nothing.
- **CASL** shares the dashboard predicates: create `can([CREATE_WORKFLOW, CREATE_WORKFLOW_V2])` (`workflowCreate`
  or super admin, `ee/workflows/ability/app`); get/PATCH/DELETE next to `GET_ONE`/`UPDATE`/`DELETE` in
  `apps/ability/workflow.ability.ts` (the APP guard picks it from `tj_app.type`); the list names no workflow,
  so like the dashboard's `GET /apps` it resolves to the app rules, where listing is open to every member and
  visibility is the list filter (`viewableAppIdsV2`). Import/export share `APP_RESOURCE_IMPORT` /
  `EXPORT_APP_V2` (import needs `appCreate`, as the dashboard's; export needs `workflowCreate` + edit on the
  workflow) and the data source import rule.
- **Service work** is the apps v2 code with `type = WORKFLOW`: `AppsService.createAppV2/listAppsV2/getAppV2/
  updateAppV2/deleteAppV2`, `ImportExportResourcesService.importResourceV2/exportResourceV2`. Delete is the
  dashboard's EE `AppsService.delete`, which refuses a workflow still referenced by an app's workflow query
  (`checkWorkflowInUseByApps`, 409 via `asV2AppConflict`).
- Identifiers: id, then name (workflows keep their name on `apps.name`); `search` matches the name only.
  DTOs are the apps `*SluglessAppV2*` ones (no slug).
- Audit: target `workflow`, adapter `WORKFLOW_AUDIT_ADAPTER` (`AppAuditAdapter`, fields `name`, `folder_id`;
  display name = name). Specs: create here, list/get/PATCH/DELETE in `apps/constants/features.ts`,
  import/export in `import-export-resources/constants/feature.ts`.
- **Open questions, resolved as dashboard behaviour**: name collisions 409 (create, PATCH, import); an import
  keeps the definition's version status (not forced to DRAFT); a workflow import needs `appCreate` (the
  dashboard's import rule only special-cases modules), not `workflowCreate`; a folder move or a create with
  `folder_id` also needs the folder-app permission (see `apps/AGENTS.md`); a definition without a `type` is
  counted against the app limit by `ResourceCountGuard` before the 400 `INVALID_WORKFLOW_DEFINITION`.

## Related modules
- `apps` — workflow is an App (`APP_TYPES.WORKFLOW`); versions/environments come from apps/versions modules. Hosts most Workflows v2 routes.
- `data-queries` / `data-sources` — query nodes execute real data queries through `DataQueriesModule`.
- `external-apis` — `'workflows'` is a `DefaultDataSourceKind`: front-end apps trigger workflows as queries (`FEATURE_KEY.EXECUTE_WORKFLOW_FROM_APP`).
- `background-processor` — unrelated; contains no workflow code. Workflow workers live in this module behind `WORKER=true`.
- `licensing` — `LICENSE_FIELD.WORKFLOWS` limits; `ai` module backs `AgentNodeService`.
