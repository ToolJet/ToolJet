import { Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { Brackets, DataSource, EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { Folder } from '@entities/folder.entity';
import { FolderScopeV2 } from './ability/v2-visibility';

export interface WorkspaceFoldersQuery {
  organizationId: string;
  type: string;
  search?: string;
  scope?: FolderScopeV2 | null;
  page: number;
  perPage: number;
}

@Injectable()
export class FoldersRepository extends Repository<Folder> {
  constructor(private dataSource: DataSource) {
    super(Folder, dataSource.createEntityManager());
  }

  /** A folder of `type` in the workspace by id, then by name; null when missing or outside `scope`. */
  async findByIdentifier(
    identifier: string,
    organizationId: string,
    type: string,
    scope?: FolderScopeV2 | null,
    manager?: EntityManager
  ): Promise<Folder | null> {
    const lookups: ['id' | 'name', string][] = isUUID(identifier) ? [['id', identifier]] : [];
    lookups.push(['name', identifier]);
    for (const [column, value] of lookups) {
      const qb = this.workspaceFolders(organizationId, type, scope, manager).andWhere(`folder.${column} = :value`, {
        value,
      });
      const folder = await qb.getOne();
      if (folder) return folder;
    }
    return null;
  }

  async queryWorkspaceFolders(
    query: WorkspaceFoldersQuery,
    manager?: EntityManager
  ): Promise<{ rows: Folder[]; totalCount: number }> {
    const qb = this.workspaceFolders(query.organizationId, query.type, query.scope, manager);
    if (query.search) qb.andWhere('folder.name ILIKE :search', { search: `%${query.search}%` });
    const [rows, totalCount] = await qb
      .orderBy('folder.name', 'ASC')
      .skip((query.page - 1) * query.perPage)
      .take(query.perPage)
      .getManyAndCount();
    return { rows, totalCount };
  }

  private workspaceFolders(
    organizationId: string,
    type: string,
    scope: FolderScopeV2 | null | undefined,
    manager?: EntityManager
  ): SelectQueryBuilder<Folder> {
    const qb = (manager ?? this.manager)
      .createQueryBuilder(Folder, 'folder')
      .where('folder.organizationId = :organizationId', { organizationId })
      .andWhere('folder.type = :type', { type });
    if (!scope) return qb;

    const holdsApp = 'EXISTS (SELECT 1 FROM folder_apps fa WHERE fa.folder_id = folder.id';
    return qb.andWhere(
      new Brackets((visible) => {
        visible.where('1 = 0');
        if (scope.folderIds.length)
          visible.orWhere('folder.id IN (:...scopeFolderIds)', { scopeFolderIds: scope.folderIds });
        if (scope.createdBy) visible.orWhere('folder.createdBy = :scopeCreatedBy', { scopeCreatedBy: scope.createdBy });
        if (scope.appIds === null) visible.orWhere(`${holdsApp})`);
        else if (scope.appIds.length) {
          visible.orWhere(`${holdsApp} AND fa.app_id IN (:...scopeAppIds))`, { scopeAppIds: scope.appIds });
        }
      })
    );
  }
}
