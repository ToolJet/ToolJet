import { DataSource, EntityManager } from 'typeorm';
import { DataQueryFolder } from '@entities/data_query_folder.entity';
import { DataQuery } from '@entities/data_query.entity';
import { ChildType } from './types';

type QueryFolderChild = { childId?: unknown; childType?: unknown };
type QueryFolderWriteBody = QueryFolderChild & { appVersionId?: unknown; items?: unknown };

export interface QueryFolderWriteRequest {
  params?: Record<string, unknown>;
  body?: unknown;
}

const asString = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/**
 * The app versions a query-folder write touches. Create carries `appVersionId`; rename and delete
 * carry the folder as `:id`; reorder carries one child, batch-reorder a list of children.
 *
 * Read before the write runs: a folder delete removes the rows the version is looked up from.
 * Ids that match no row are dropped, so the result can be empty.
 */
export async function resolveQueryFolderVersionIds(
  db: DataSource | EntityManager,
  request: QueryFolderWriteRequest
): Promise<string[]> {
  const body = (request.body ?? {}) as QueryFolderWriteBody;

  const bodyVersionId = asString(body.appVersionId);
  if (bodyVersionId) return [bodyVersionId];

  const findVersionIdOf = async (entity: typeof DataQueryFolder | typeof DataQuery, id: string) => {
    const row = await db
      .getRepository<DataQueryFolder | DataQuery>(entity)
      .findOne({ where: { id }, select: ['id', 'appVersionId'] });
    return row?.appVersionId;
  };

  const folderId = asString(request.params?.id);
  if (folderId) {
    const versionId = await findVersionIdOf(DataQueryFolder, folderId);
    return versionId ? [versionId] : [];
  }

  const children: QueryFolderChild[] = Array.isArray(body.items) ? body.items : [body];
  const versionIds = await Promise.all(
    children.map((child) => {
      const childId = asString(child?.childId);
      if (!childId) return undefined;
      return findVersionIdOf(child.childType === ChildType.FOLDER ? DataQueryFolder : DataQuery, childId);
    })
  );
  return [...new Set(versionIds.filter((id): id is string => !!id))];
}
