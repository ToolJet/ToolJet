import { UserEntity } from '@modules/app/decorators/user.decorator';
import { DataSourceEntity } from '@modules/app/decorators/data-source.decorator';
import { AddToLibraryDto, CreateDataQueryDto, RunDataQueryDto, RunLibraryQueryDto, UpdateDataQueryDto } from '../dto';
import { UpdatingReferencesOptionsDto } from '../dto';
import { AppAbility } from '@modules/casl/casl-ability.factory';
import { App } from '@entities/app.entity';
import { UpdateSourceDto } from '../dto';
import { Response } from 'express';
export interface IDataQueriesController {
  index(user: UserEntity, app: App, versionId: string, mode?: string): Promise<object>;

  create(
    user: UserEntity,
    dataSource: DataSourceEntity,
    versionId: string,
    dataQueryDto: CreateDataQueryDto
  ): Promise<object>;

  updateDataQuery(
    user: UserEntity,
    app: App,
    dataQueryId: string,
    versionId: string,
    updateDataQueryDto: UpdateDataQueryDto,
    dataSource?: DataSourceEntity
  ): Promise<void>;

  addToLibrary(
    user: UserEntity,
    app: App,
    dataQueryId: string,
    versionId: string,
    dto: AddToLibraryDto
  ): Promise<{
    query: { id: string; name: string; kind: 'library'; data_source_id: string; options: Record<string, unknown> };
    libraryQueryId: string;
    libraryVersionId: string;
  }>;

  bulkUpdate(
    user: UserEntity,
    versionId: string,
    updatingReferencesOptions: UpdatingReferencesOptionsDto
  ): Promise<object>;

  delete(dataQueryId: string, versionId: string): Promise<void>;

  runQueryOnBuilder(
    user: UserEntity,
    app: App,
    dataQueryId: string,
    environmentId: string,
    updateDataQueryDto: RunDataQueryDto,
    ability: AppAbility,
    dataSource: DataSourceEntity,
    response: Response,
    mode?: string,
    appAbility?: AppAbility
  ): Promise<object>;

  runQuery(
    user: UserEntity,
    app: App,
    dataQueryId: string,
    updateDataQueryDto: RunDataQueryDto,
    response: Response
  ): Promise<object>;

  getLibraryDefinition(user: UserEntity, app: App, dataQueryId: string): Promise<object>;

  runLibraryQuery(
    user: UserEntity,
    app: App,
    dataQueryId: string,
    dto: RunLibraryQueryDto,
    response: Response
  ): Promise<object>;

  previewQuery(
    user: UserEntity,
    app: App,
    dataSource: DataSourceEntity,
    updateDataQueryDto: UpdateDataQueryDto,
    environmentId: string,
    response: Response
  ): Promise<object>;

  changeQueryDataSource(
    user: UserEntity,
    dataSource: DataSourceEntity,
    queryId: string,
    updateDataQueryDto: UpdateSourceDto
  ): Promise<void>;
}
