import {
  DataSource,
  EntitySubscriberInterface,
  EventSubscriber,
  In,
  InsertEvent,
  LoadEvent,
  Not,
  UpdateEvent,
} from 'typeorm';
import { App } from 'src/entities/app.entity';
import { AppVersion, AppVersionType } from 'src/entities/app_version.entity';
import { VersionRepository } from '@modules/versions/repository';
import { AppsRepository } from '@modules/apps/repository';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';
import { AppEnvironmentUtilService } from '@modules/app-environments/util.service';
import { skipAppEditingVersionHydration } from './hydration-context';

// Re-exported so existing importers keep working.
export { skipAppEditingVersionHydration };

@EventSubscriber()
export class AppsSubscriber implements EntitySubscriberInterface {
  constructor(
    protected readonly appVersionRepository: VersionRepository,
    protected readonly appRepository: AppsRepository,
    protected readonly datasourceRepository: DataSource,
    protected readonly gitSyncConfigsUtilService: GitSyncConfigsUtilService,
    protected readonly appEnvironmentUtilService: AppEnvironmentUtilService
  ) {
    datasourceRepository.subscribers.push(this);
  }

  async afterInsert(event: InsertEvent<any>): Promise<void> {
    // No-op: apps.slug is never auto-filled at insert time for any app type.
    // Workflows previously got their placeholder filled here because they read
    // apps.slug as their functional slug; now they use app_versions.slug like
    // every other type and apps.slug stays NULL (Postgres allows multiple NULLs
    // on the UNIQUE column).
  }

  async afterUpdate(event: UpdateEvent<any>): Promise<void> {
    // Bump apps.updated_at when an AppVersion is saved (status flip, content write,
    // metadata change, hydrate write-back). Inserts intentionally do NOT bump — a new
    // version row landing on branch A shouldn't bubble to the top of branch B's listing.
    // The branch-aware listing query orders by appVersions.updatedAt directly for the
    // branchId case; apps.updated_at remains useful as a coarse fallback for non-branch
    // listings.
    const entity = event.entity;
    if (entity && (entity as any).constructor?.name === 'AppVersion' && (entity as any).appId) {
      await event.manager.update(App, { id: (entity as any).appId }, { updatedAt: new Date() });
    }
  }

  async afterLoad(app: any, event?: LoadEvent<App>): Promise<void> {
    // Only fire for App entity loads (single-app/editor paths). AppBase is used by
    // list/admin queries (e.g. /api/folder-apps, /api/apps listing) where the per-row
    // editingVersion lookup would amount to N+1; those callers resolve metadata via
    // explicit JOINs instead.
    if (!(app instanceof App)) return;
    if (!app || (app as any).__loaded) return;

    (app as any).__loaded = true;

    if (skipAppEditingVersionHydration.getStore()) return;

    // Partial selects (e.g. select: ['id']) don't need editingVersion, and the git-sync license
    // lookup below needs the workspace id — cloud licenses are per workspace and throw without it.
    if (!app.organizationId) return;

    // TypeORM runs this hook while the loading query still holds its pooled connection, and runs
    // it for every loaded App in parallel. Read on that same connection (event.manager) — taking
    // fresh ones per App exhausts the pool when one query loads many Apps.
    const manager = event?.manager;

    // Git-sync detection via the central util — gates on license + provider + branch.
    const details = await this.gitSyncConfigsUtilService.getDetails(app.organizationId, undefined, { manager });
    const isGitEnabled = details.isEnabled;

    if (isGitEnabled) {
      // Git on: every editing-version read is branch-scoped. Callers must
      // resolve via x-branch-id (see EE AppsService.getOne lines 257-265 for
      // the canonical override). Leaving `editingVersion` undefined here
      // forces the caller to do its own branch lookup instead of silently
      // serving a stale or wrong-branch row. `isStub` is also left untouched
      // — stub detection in git-on flows is branch-scoped (see
      // ee/apps/service.ts:218-220).
      return;
    }

    // Git off: fall back to most-recent non-BRANCH non-stub
    // VERSION row, preferring one in an enabled environment. These rows live on the org's default branch, and there is a
    // single non-stub VERSION DRAFT per app here, so this is deterministic.
    const m = manager ?? this.appVersionRepository.manager;
    const where = { appId: app.id, versionType: Not(AppVersionType.BRANCH), isStub: false };
    const { envs } = await this.appEnvironmentUtilService.getEffectiveSetup(app.organizationId, m);
    const enabledEnvIds = envs.filter((env) => env.enabled).map((env) => env.id);
    const editingVersion =
      (await m.findOne(AppVersion, {
        where: { ...where, currentEnvironmentId: In(enabledEnvIds) },
        order: { updatedAt: 'DESC' },
      })) ?? (await m.findOne(AppVersion, { where, order: { updatedAt: 'DESC' } }));

    if (!editingVersion) {
      (app as any).isStub = true;
      return;
    }

    (app as any).isStub = false;
    (app as any).editingVersion = editingVersion;
  }
}
