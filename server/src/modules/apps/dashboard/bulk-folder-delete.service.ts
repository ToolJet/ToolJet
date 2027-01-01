import { HttpException } from '@nestjs/common';
import { DataSource, EntityNotFoundError } from 'typeorm';
import { App } from '@entities/app.entity';
import { Folder } from '@entities/folder.entity';
import { User } from '@entities/user.entity';
import { AppsRepository } from '@modules/apps/repository';
import { FoldersService } from '@modules/folders/service';
import { BulkDeleteService } from './bulk-delete.service';
import { DashboardService } from './dashboard.service';
import { BulkDeleteFoldersDto, BulkResultResponseDto, bulkResult } from './dto/bulk.dto';

type FolderPlan = { folder: Folder; toDelete: App[] };

// Not @Injectable: provided by a factory in apps/module.ts (edition-resolved FoldersService / AppsRepository).
export class BulkFolderDeleteService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly dashboardService: DashboardService,
    private readonly foldersService: FoldersService,
    private readonly bulkDeleteService: BulkDeleteService,
    private readonly appsRepository: AppsRepository
  ) {}

  async delete(user: User, dto: BulkDeleteFoldersDto): Promise<BulkResultResponseDto> {
    await this.dashboardService.assertBranchInWorkspace(user, dto.branch_id);
    const permissions = await this.dashboardService.permissions(user, dto.type);
    const withApps = dto.mode === 'folder_and_apps';

    const plans: FolderPlan[] = [];
    const blockedIds: string[] = [];
    const folders = await this.dataSource.manager
      .createQueryBuilder(Folder, 'folder')
      .where('folder.organization_id = :organizationId', { organizationId: user.organizationId })
      .andWhere('folder.id = ANY(:ids::uuid[])', { ids: dto.folder_ids })
      .getMany();
    const byId = new Map(folders.map((folder) => [folder.id, folder]));
    for (const id of dto.folder_ids) {
      const folder = byId.get(id.toLowerCase());
      // Already gone, so a repeated request succeeds. Another workspace's id gets the same answer.
      if (!folder) continue;
      if (folder.type === dto.type && (await this.passesFolderChecks(user, folder))) {
        plans.push({ folder, toDelete: [] });
      } else {
        blockedIds.push(id);
      }
    }

    if (blockedIds.length) return bulkResult(blockedIds);

    const gitRules = this.bulkDeleteService.gitRules(user);
    if (withApps) {
      const rows: { folder_id: string; app_id: string }[] = await this.dataSource.query(
        'SELECT DISTINCT folder_id, app_id FROM folder_apps WHERE folder_id = ANY($1::uuid[])',
        [plans.map((plan) => plan.folder.id)]
      );
      const apps = await this.appsRepository.findForBulkDelete(
        [...new Set(rows.map((row) => row.app_id))],
        user.organizationId,
        dto.branch_id
      );
      const plansById = new Map(plans.map((plan) => [plan.folder.id, plan]));
      for (const row of rows) {
        const app = apps.get(row.app_id);
        if (
          app &&
          (await this.bulkDeleteService.canDelete(user, permissions, dto.type, app, gitRules, dto.branch_id))
        ) {
          plansById.get(row.folder_id).toDelete.push(app);
        }
      }
    }

    const refused: string[] = [];
    for (const plan of plans) {
      for (const app of plan.toDelete) {
        await this.bulkDeleteService.deleteOne(app, user, gitRules, dto.branch_id);
      }
      try {
        await this.foldersService.deleteFolder(user, plan.folder.id);
      } catch (error) {
        // Another request deleted the folder first.
        if (error instanceof EntityNotFoundError) continue;
        if (!(error instanceof HttpException)) throw error;
        refused.push(plan.folder.id);
      }
    }
    return bulkResult(refused);
  }

  private async passesFolderChecks(user: User, folder: Folder): Promise<boolean> {
    try {
      await this.foldersService.assertFolderDeletable(user, folder, this.dataSource.manager);
      return true;
    } catch (error) {
      if (error instanceof HttpException) return false;
      throw error;
    }
  }
}
