import { Injectable } from '@nestjs/common';
import { DataSource, Repository, SelectQueryBuilder } from 'typeorm';
import { WorkflowExecution } from '@entities/workflow_execution.entity';
import { App } from '@entities/app.entity';
import { AppsRepository } from '@modules/apps/repository';
import { AppVersion } from '@entities/app_version.entity';
import { AppEnvironment } from '@entities/app_environments.entity';
import { WorkflowSchedule } from '@entities/workflow_schedule.entity';
import { ExecutionListFilters, ExecutionListRow } from '../types/execution-list';

export const STATUS_FILTER_TO_PREDICATE: Record<string, string> = {
  running:
    "(execution.executed = false AND execution.status NOT IN ('waiting', 'waiting_for_delay', 'terminated', 'failure'))",
  waiting: "(execution.status IN ('waiting', 'waiting_for_delay'))",
  success: "(execution.executed = true AND execution.status = 'success')",
  failed: "(execution.executed = true AND execution.status = 'failure')",
  // Not gated on executed: older terminated rows have executed = false.
  terminated: "(execution.status = 'terminated')",
};

const RUN_APP_ID =
  'COALESCE(execution.app_id, (SELECT av_run.app_id FROM app_versions av_run WHERE av_run.id = execution.app_version_id))';
const RUN_IN_ORGANIZATION = `(execution.organization_id = :organizationId OR (execution.organization_id IS NULL AND execution.app_version_id IN (
  SELECT av_org.id FROM app_versions av_org JOIN apps a_org ON a_org.id = av_org.app_id WHERE a_org.organization_id = :organizationId
)))`;

// TODO: remove RUN_APP_ID's and RUN_IN_ORGANIZATION's app version fallbacks and LEGACY_RUN_TRIGGER at the next LTS
// cutoff, once every supported upgrade path has run BackfillWorkspaceColumnsOnWorkflowExecutions.
/** A run the run history backfill has not reached yet: the trigger it will write (see toExecutionListItem). */
const LEGACY_RUN_TRIGGER = `(CASE WHEN execution.organization_id IS NOT NULL THEN NULL
  WHEN execution.schedule_id IS NOT NULL THEN 'schedule' ELSE 'unknown' END)`;

@Injectable()
export class WorkflowExecutionRepository extends Repository<WorkflowExecution> {
  constructor(
    private dataSource: DataSource,
    private readonly appsRepository: AppsRepository
  ) {
    super(WorkflowExecution, dataSource.createEntityManager());
  }

  async listForOrganization(
    organizationId: string,
    filters: ExecutionListFilters,
    page: number,
    perPage: number
  ): Promise<{ rows: ExecutionListRow[]; total: number }> {
    const idQuery = this.createQueryBuilder('execution').where(RUN_IN_ORGANIZATION, { organizationId });
    this.applyListFilters(idQuery, filters);

    const total = await idQuery.getCount();

    idQuery
      .select('execution.id')
      .orderBy('execution.createdAt', 'DESC')
      // id tiebreaker: created_at ties would repeat or drop rows across pages.
      .addOrderBy('execution.id', 'DESC')
      .skip((page - 1) * perPage)
      .take(perPage);

    const ids = (await idQuery.getMany()).map((row) => row.id);
    if (ids.length === 0) return { rows: [], total };

    const decorated = await this.createQueryBuilder('execution')
      .leftJoinAndMapOne('execution.appVersion', AppVersion, 'av', 'av.id = execution.app_version_id')
      .leftJoinAndSelect('av.branch', 'branch')
      .leftJoinAndMapOne('execution.app', App, 'app', 'app.id = COALESCE(execution.app_id, av.app_id)')
      .leftJoinAndMapOne('execution.environment', AppEnvironment, 'env', 'env.id = execution.environment_id')
      .leftJoinAndMapOne('execution.schedule', WorkflowSchedule, 'sch', 'sch.id = execution.schedule_id')
      .where('execution.id IN (:...ids)', { ids })
      .getMany();

    const byId = new Map(decorated.map((row) => [row.id, row]));
    const rows = ids
      .map((id) => byId.get(id))
      .filter((row): row is WorkflowExecution => row !== undefined) as ExecutionListRow[];

    // The join above carries raw `apps.name`, which is NULL for workflows created since the name
    // moved onto app_versions. Resolve the canonical name the Workflows page shows.
    await this.appsRepository.overlayWorkflowNames(
      organizationId,
      rows.map((row) => row.app).filter((app): app is App => !!app)
    );
    for (const row of rows) {
      if (row.app && !row.app.name && row.appVersion?.appName) row.app.name = row.appVersion.appName;
    }

    return { rows, total };
  }

  private applyListFilters(query: SelectQueryBuilder<WorkflowExecution>, filters: ExecutionListFilters): void {
    if (filters.statuses?.length) {
      const predicates = filters.statuses
        .map((status) => STATUS_FILTER_TO_PREDICATE[status])
        .filter((predicate): predicate is string => !!predicate);
      if (predicates.length) query.andWhere(`(${predicates.join(' OR ')})`);
    }
    if (filters.appId) {
      query.andWhere(`${RUN_APP_ID} = :appId`, { appId: filters.appId });
    }
    if (filters.environmentId) {
      query.andWhere('execution.environment_id = :environmentId', { environmentId: filters.environmentId });
    }
    if (filters.triggers?.length) {
      query.andWhere(`(execution.trigger_type IN (:...triggers) OR ${LEGACY_RUN_TRIGGER} IN (:...triggers))`, {
        triggers: filters.triggers,
      });
    }
    if (filters.folderId) {
      // Subquery, not join: id query must stay join-free for LIMIT pushdown.
      query.andWhere(
        `${RUN_APP_ID} IN (SELECT folder_apps.app_id FROM folder_apps WHERE folder_apps.folder_id = :folderId)`,
        { folderId: filters.folderId }
      );
    }
    if (filters.from) {
      query.andWhere('execution.created_at >= :from', { from: filters.from });
    }
    if (filters.to) {
      query.andWhere('execution.created_at <= :to', { to: filters.to });
    }
  }
}
