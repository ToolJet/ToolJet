import { UpdateLibraryDraftDto } from '../dto/lifecycle';
import { RunLibraryDraftDto } from '../dto/execution';
import { CreateLibraryQueryDto, UpdateLibraryQueryDto, ChangeLibraryDataSourceDto } from '../dto';
import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { QueryLibraryService } from '../service';
import { assertStrictLibraryBody } from './strict-library-body.guard';
@Injectable()
export class ValidateLibraryDataSourceGuard implements CanActivate {
  constructor(private readonly service: QueryLibraryService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    if (request.params.environmentId !== undefined) {
      const dto = assertStrictLibraryBody(RunLibraryDraftDto, request.body);
      const { dataSource } = await this.service.resolveRunTarget(request.user, request.tj_library_query, dto);
      request.tj_data_source = dataSource;
      request.tj_resource_id = dataSource.id;
      return true;
    }
    // Global pipes strip unknown properties before route pipes run. Reject them here, before that happens.
    const dtoType =
      request.method === 'PATCH'
        ? request.params.draftId
          ? UpdateLibraryDraftDto
          : UpdateLibraryQueryDto
        : request.method === 'PUT'
          ? ChangeLibraryDataSourceDto
          : CreateLibraryQueryDto;
    assertStrictLibraryBody(dtoType as typeof CreateLibraryQueryDto, request.body);
    if (request.method === 'PATCH') return true; // The locked mutation authorizes the explicit stored snapshot.
    const sourceId = request.body.dataSourceId;
    const dataSource = await this.service.authorizeDataSource(request.user, sourceId);
    request.tj_data_source = dataSource;
    request.tj_resource_id = dataSource?.id;
    return true;
  }
}
