import { plainToInstance } from 'class-transformer';
import { BranchQueryDto } from './dto/pins.dto';
import {
  Body,
  ClassSerializerInterceptor,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { User as UserEntity } from '@entities/user.entity';
import { InitModule } from '@modules/app/decorators/init-module';
import { InitFeature } from '@modules/app/decorators/init-feature.decorator';
import { User } from '@modules/app/decorators/user.decorator';
import { MODULES } from '@modules/app/constants/modules';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';
import { FeatureAbilityGuard } from '../ability/guard';
import { ValidateDataSourceGuard } from '../guards/validate-query-source.guard';
import { FEATURE_KEY } from '../constants';
import { DataSourcesBulkService } from './bulk.service';
import { DataSourcesBulkFolderDeleteService } from './bulk-folder-delete.service';
import { DataSourcesDashboardService } from './dashboard.service';
import {
  BulkDeleteDataSourceFoldersDto,
  BulkDeleteDataSourcesDto,
  BulkMoveDataSourcesDto,
  BulkRemoveDataSourcesDto,
  BulkResultResponseDto,
} from './dto/bulk.dto';
import { DataSourceKindsResponseDto, ListDataSourcesV2QueryDto, ListDataSourcesV2ResponseDto } from './dto/list.dto';
import { ListDependentsQueryDto, ListDependentsResponseDto } from './dto/dependents.dto';
import { SaveAllDataSourceEnvironmentsDto, SaveAllDataSourceEnvironmentsQueryDto } from './dto/save-all.dto';

@InitModule(MODULES.GLOBAL_DATA_SOURCE)
@Controller({ path: 'data-sources', version: '2' })
@UseInterceptors(ClassSerializerInterceptor)
export class DataSourcesDashboardController {
  constructor(
    private readonly dashboardService: DataSourcesDashboardService,
    private readonly bulkService: DataSourcesBulkService,
    private readonly bulkFolderDeleteService: DataSourcesBulkFolderDeleteService
  ) {}

  @InitFeature(FEATURE_KEY.GET)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Get()
  list(@User() user: UserEntity, @Query() query: ListDataSourcesV2QueryDto): Promise<ListDataSourcesV2ResponseDto> {
    return this.dashboardService.list(user, query);
  }

  @InitFeature(FEATURE_KEY.GET)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Get('kinds')
  async kinds(@User() user: UserEntity, @Query() query: BranchQueryDto): Promise<DataSourceKindsResponseDto> {
    return plainToInstance(DataSourceKindsResponseDto, {
      kinds: await this.dashboardService.kinds(user, query.branch_id),
    });
  }

  // Same ability as the v1 dependent-queries count: admins and users who can delete data sources.
  @InitFeature(FEATURE_KEY.QUERIES_LINKED_TO_DATASOURCE)
  @UseGuards(JwtAuthGuard, ValidateDataSourceGuard, FeatureAbilityGuard)
  @Get(':id/dependents')
  dependents(
    @User() user: UserEntity,
    @Param('id') dataSourceId: string,
    @Query() query: ListDependentsQueryDto
  ): Promise<ListDependentsResponseDto> {
    return this.dashboardService.dependents(user, dataSourceId, query);
  }

  // Bulk routes: coarse gate = listing; per-item checks run in the bulk services.
  @InitFeature(FEATURE_KEY.GET)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Post('bulk-delete')
  @HttpCode(200)
  bulkDelete(@User() user: UserEntity, @Body() body: BulkDeleteDataSourcesDto): Promise<BulkResultResponseDto> {
    return this.bulkService.delete(user, body);
  }

  @InitFeature(FEATURE_KEY.GET)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Post('bulk-move')
  @HttpCode(200)
  bulkMove(@User() user: UserEntity, @Body() body: BulkMoveDataSourcesDto): Promise<BulkResultResponseDto> {
    return this.bulkService.move(user, body);
  }

  @InitFeature(FEATURE_KEY.GET)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Post('bulk-remove')
  @HttpCode(200)
  bulkRemove(@User() user: UserEntity, @Body() body: BulkRemoveDataSourcesDto): Promise<BulkResultResponseDto> {
    return this.bulkService.remove(user, body);
  }

  @InitFeature(FEATURE_KEY.GET)
  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @Post('folders/bulk-delete')
  @HttpCode(200)
  bulkDeleteFolders(
    @User() user: UserEntity,
    @Body() body: BulkDeleteDataSourceFoldersDto
  ): Promise<BulkResultResponseDto> {
    return this.bulkFolderDeleteService.delete(user, body);
  }

  // Git-sync edit rule runs per environment in the service; the v1 guard reads one from the query.
  @InitFeature(FEATURE_KEY.UPDATE)
  @UseGuards(JwtAuthGuard, ValidateDataSourceGuard, FeatureAbilityGuard)
  @Put(':id')
  @HttpCode(204)
  saveAll(
    @User() user: UserEntity,
    @Param('id') dataSourceId: string,
    @Query() query: SaveAllDataSourceEnvironmentsQueryDto,
    @Body() body: SaveAllDataSourceEnvironmentsDto
  ): Promise<void> {
    return this.dashboardService.saveAll(user, dataSourceId, body, query.branch_id);
  }
}
