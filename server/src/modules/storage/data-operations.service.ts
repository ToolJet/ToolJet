import { Injectable, NotImplementedException } from '@nestjs/common';
import { QueryResult, QueryService } from '@tooljet/plugins/dist/packages/common/lib';
import { StorageQueryContext, StorageQueryOptions } from './types';

/*
  CE stub of the ToolJet Storage data source. Storage is an enterprise feature; the implementation lives in
  ee/storage/data-operations.service.ts. PluginsServiceSelector routes the `tooljetstorage` kind here, so a run on CE
  answers 501.
*/
@Injectable()
export class TooljetStorageDataOperationsService implements QueryService {
  async run(
    sourceOptions: object,
    queryOptions: StorageQueryOptions,
    dataSourceCacheId: string,
    dataSourceCacheUpdatedAt: string,
    context: StorageQueryContext
  ): Promise<QueryResult> {
    throw new NotImplementedException();
  }
}
