import { ClassSerializerInterceptor, Controller, UseInterceptors } from '@nestjs/common';
import { Request, Response } from 'express';
import { MODULES } from '@modules/app/constants/modules';
import { InitModule } from '@modules/app/decorators/init-module';
import {
  DataSourceV2ResponseDto,
  GetDataSourceV2QueryDto,
  ListDataSourceQueriesV2QueryDto,
  ListDataSourceQueriesV2ResponseDto,
  ListDataSourcesV2QueryDto,
  ListDataSourcesV2ResponseDto,
  TestDataSourceConnectionV2Dto,
  TestDataSourceConnectionV2ResponseDto,
} from './dto/v2';

@Controller({ path: 'ext', version: '2' })
@InitModule(MODULES.GLOBAL_DATA_SOURCE)
// No @UseGuards here: inherited guards would run before the Enterprise auth guard.
@UseInterceptors(ClassSerializerInterceptor)
export class DataSourcesControllerV2 {
  listDataSources(
    query: ListDataSourcesV2QueryDto,
    request: Request,
    response: Response
  ): Promise<ListDataSourcesV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  getDataSource(query: GetDataSourceV2QueryDto, request: Request): Promise<DataSourceV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  listDataSourceQueries(
    query: ListDataSourceQueriesV2QueryDto,
    request: Request,
    response: Response
  ): Promise<ListDataSourceQueriesV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
  testConnection(dto: TestDataSourceConnectionV2Dto, request: Request): Promise<TestDataSourceConnectionV2ResponseDto> {
    throw new Error('Method not implemented.');
  }
}
