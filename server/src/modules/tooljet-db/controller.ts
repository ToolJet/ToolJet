import {
  All,
  Controller,
  Req,
  Res,
  Next,
  UseGuards,
  Get,
  Post,
  Body,
  Param,
  Query,
  Delete,
  Patch,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  UseFilters,
  Put,
  ParseUUIDPipe,
} from '@nestjs/common';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';
import { OrganizationValidateGuard } from '@modules/app/guards/organization-validate.guard';
import { TableCountGuard } from '@modules/licensing/guards/table.guard';
import { decamelizeKeys } from 'humps';
import { decamelizeKeysExcept } from 'src/helpers/utils.helper';
import { plainToInstance, instanceToPlain } from 'class-transformer';
import { TableMigrationsResponseDto } from './dto/table-migrations-response.dto';
import { MissingTableResponseDto } from './dto/missing-table.dto';

import {
  CreatePostgrestTableDto,
  EditTableDto,
  AddColumnDto,
  MigrationNameQueryDto,
  EditColumnRequestDto,
  CreateForeignKeyRequestDto,
  UpdateForeignKeyRequestDto,
} from './dto';
import { PromoteTableDto } from './dto/promote.dto';
import { RawSqlMigrationDto } from './dto/raw-sql-migration.dto';
import { RevertMigrationDto } from './dto/revert-migration.dto';
import { SqlExecutionDto } from './dto/sql-execution.dto';
import { SetRowDefaultDto } from './dto/set-row-default.dto';
import { TooljetDbPromoteService } from './services/tooljet-db-promote.service';
import { TooljetDbEnvironmentAssignmentService } from './services/tooljet-db-environment-assignment.service';
import { TooljetDbRawSqlMigrationService } from './services/tooljet-db-raw-sql-migration.service';
import { TooljetDbDataOperationsService } from './services/tooljet-db-data-operations.service';
import { User } from '@modules/app/decorators/user.decorator';
import { User as UserEntity } from '@entities/user.entity';
import { FileInterceptor } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { TooljetDbExceptionFilter } from '@modules/tooljet-db/filters/tooljetdb-exception-filter';
import { PostgrestProxyService } from './services/postgrest-proxy.service';
import { TooljetDbBulkUploadService } from './services/tooljet-db-bulk-upload.service';
import { OrganizationAuthGuard } from '@modules/session/guards/organization-auth.guard';
import { TooljetDbTableOperationsService } from './services/tooljet-db-table-operations.service';
import { InitModule } from '@modules/app/decorators/init-module';
import { MODULES } from '@modules/app/constants/modules';
import { InitFeature } from '@modules/app/decorators/init-feature.decorator';
import { FEATURE_KEY } from './constants';
import { FeatureAbilityGuard } from './ability/guard';
import { TjdbSchemaCreateGuard, TjdbSchemaEditGuard } from './guards/tjdb-schema-edit.guard';
import {
  TjdbBranchScope,
  TjdbDataQueryBranchInterceptor,
} from '@modules/tooljet-db/interceptors/tjdb-branch.interceptor';

@Controller('tooljet-db')
@UseFilters(TooljetDbExceptionFilter)
@InitModule(MODULES.TOOLJET_DATABASE)
@TjdbBranchScope('request')
export class TooljetDbController {
  protected readonly pinoLogger: Logger;
  protected MAX_CSV_FILE_SIZE;

  constructor(
    protected readonly tableOperationsService: TooljetDbTableOperationsService,
    protected readonly postgrestProxyService: PostgrestProxyService,
    protected readonly bulkUploadService: TooljetDbBulkUploadService,
    protected readonly promoteService: TooljetDbPromoteService,
    protected readonly environmentAssignmentService: TooljetDbEnvironmentAssignmentService,
    protected readonly rawSqlMigrationService: TooljetDbRawSqlMigrationService,
    protected readonly dataOperationsService: TooljetDbDataOperationsService,
    protected readonly logger: Logger
  ) {
    this.pinoLogger = logger;
    this.MAX_CSV_FILE_SIZE =
      process.env?.TOOLJET_DB_BULK_UPLOAD_MAX_CSV_FILE_SIZE_MB &&
      !isNaN(Number(process.env.TOOLJET_DB_BULK_UPLOAD_MAX_CSV_FILE_SIZE_MB))
        ? 1024 * 1024 * Number(process.env.TOOLJET_DB_BULK_UPLOAD_MAX_CSV_FILE_SIZE_MB)
        : 1024 * 1024 * 5; // 5MB
  }

  @InitFeature(FEATURE_KEY.PROXY_POSTGREST)
  @All('/proxy/*')
  @UseInterceptors(TjdbDataQueryBranchInterceptor)
  @UseGuards(OrganizationAuthGuard, FeatureAbilityGuard)
  async proxy(@Req() req, @Res() res, @Next() next) {
    return this.postgrestProxyService.proxy(req, res, next);
  }

  @InitFeature(FEATURE_KEY.VIEW_TABLES)
  @Get('/organizations/:organizationId/tables')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard)
  async tables(@Param('organizationId') organizationId) {
    const result = await this.tableOperationsService.perform(organizationId, 'view_tables', {}, undefined);
    return decamelizeKeys({ result });
  }

  // Names the apps using each table, so it takes the ability of table dependents, not of listing tables.
  @InitFeature(FEATURE_KEY.TABLE_DEPENDENTS)
  @Get('/organizations/:organizationId/tables/missing')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard)
  async missingTables(@Param('organizationId') organizationId: string) {
    const result = await this.findMissingTables(organizationId);
    const whitelisted = instanceToPlain(
      plainToInstance(MissingTableResponseDto, result, { excludeExtraneousValues: true })
    );
    return decamelizeKeys({ result: whitelisted });
  }

  // Edition seam. CE lists none.
  protected async findMissingTables(_organizationId: string): Promise<MissingTableResponseDto[]> {
    return [];
  }

  @InitFeature(FEATURE_KEY.VIEW_TABLES)
  @Get('/tables/limits/:organizationId')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard)
  async getTablesLimit(@Param('organizationId') organizationId) {
    const data = await this.tableOperationsService.getTablesLimit(organizationId);
    return data;
  }

  @InitFeature(FEATURE_KEY.VIEW_TABLES)
  @Get('/rows/limits/:organizationId')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard)
  async getRowsLimit(@Param('organizationId') organizationId) {
    const data = await this.tableOperationsService.getRowsLimit(organizationId);
    return data;
  }

  @InitFeature(FEATURE_KEY.VIEW_TABLE)
  @Get('/organizations/:organizationId/table/:tableName')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard)
  async table(
    @Param('organizationId') organizationId,
    @Param('tableName') tableName,
    @Query('environment_id', new ParseUUIDPipe({ optional: true })) environmentId?: string
  ) {
    const result = await this.tableOperationsService.perform(
      organizationId,
      'view_table',
      { table_name: tableName },
      environmentId
    );
    const decamelizedResult = decamelizeKeys({ result });
    decamelizedResult['result']['configurations'] = result.configurations || {};
    return decamelizedResult;
  }

  @InitFeature(FEATURE_KEY.CREATE_TABLE)
  @Post('/organizations/:organizationId/table')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, TableCountGuard, FeatureAbilityGuard, TjdbSchemaCreateGuard)
  async createTable(@Body() createTableDto: CreatePostgrestTableDto, @Param('organizationId') organizationId) {
    const result = await this.tableOperationsService.perform(organizationId, 'create_table', createTableDto, undefined);
    return decamelizeKeys({ result });
  }

  @InitFeature(FEATURE_KEY.RENAME_TABLE)
  @Patch('/organizations/:organizationId/table/:tableName')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard, TjdbSchemaEditGuard)
  async editTable(@Body() editTableBody: EditTableDto, @Param('organizationId') organizationId) {
    const result = await this.tableOperationsService.perform(organizationId, 'edit_table', editTableBody, undefined);
    return decamelizeKeys({ result });
  }

  @InitFeature(FEATURE_KEY.DROP_TABLE)
  @Delete('/organizations/:organizationId/table/:tableName')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard, TjdbSchemaEditGuard)
  async dropTable(
    @User() user: UserEntity,
    @Param('organizationId') organizationId,
    @Param('tableName') tableName,
    @Query() query: MigrationNameQueryDto
  ) {
    const tableId = await this.tableOperationsService.perform(
      organizationId,
      'drop_table',
      { table_name: tableName, migration_name: query.migration_name },
      undefined
    );
    await this.afterTableDropped(user, tableName, tableId);
    return decamelizeKeys({ result: true });
  }

  // For a table git dropped that higher environments still hold. A leftover has no live development relation, so
  // the edit guard leaves it through on a synced default branch.
  @InitFeature(FEATURE_KEY.DROP_TABLE)
  @Delete('/organizations/:organizationId/tables/:tableId/leftover')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard, TjdbSchemaEditGuard)
  async dropLeftoverTable(@Param('organizationId') organizationId, @Param('tableId', ParseUUIDPipe) tableId: string) {
    await this.tableOperationsService.dropLeftoverTable(organizationId, tableId);
    return decamelizeKeys({ result: true });
  }

  // Edition seam: EE auto-commits the drop to git when git sync is on. CE does nothing.
  protected async afterTableDropped(_user: UserEntity, _tableName: string, _tableId: string): Promise<void> {}

  @InitFeature(FEATURE_KEY.ADD_COLUMN)
  @Post('/organizations/:organizationId/table/:tableName/column')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard, TjdbSchemaEditGuard)
  async addColumn(
    @Param('organizationId') organizationId,
    @Param('tableName') tableName,
    @Body() addColumnBody: AddColumnDto
  ) {
    const params = {
      table_name: tableName,
      column: addColumnBody.column,
      foreign_keys: addColumnBody?.foreign_keys || [],
      migration_name: addColumnBody.migration_name,
    };
    const result = await this.tableOperationsService.perform(organizationId, 'add_column', params, undefined);
    return decamelizeKeys({ result });
  }

  @InitFeature(FEATURE_KEY.DROP_COLUMN)
  @Delete('/organizations/:organizationId/table/:tableName/column/:columnName')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard, TjdbSchemaEditGuard)
  async dropColumn(
    @Param('organizationId') organizationId,
    @Param('tableName') tableName,
    @Param('columnName') columnName,
    @Query() query: MigrationNameQueryDto
  ) {
    const params = {
      table_name: tableName,
      column: { column_name: columnName },
      migration_name: query.migration_name,
    };

    const result = await this.tableOperationsService.perform(organizationId, 'drop_column', params, undefined);
    return decamelizeKeys({ result });
  }

  @InitFeature(FEATURE_KEY.BULK_UPLOAD)
  @UseInterceptors(FileInterceptor('file'))
  @Post('/organizations/:organizationId/table/:tableName/bulk-upload')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard)
  async bulkUpload(
    @Param('organizationId') organizationId,
    @Param('tableName') tableName,
    @UploadedFile() file: any,
    @Query('environment_id', new ParseUUIDPipe({ optional: true })) environmentId?: string
  ) {
    if (file?.size > this.MAX_CSV_FILE_SIZE) {
      throw new BadRequestException(`File size cannot be greater than ${this.MAX_CSV_FILE_SIZE / (1024 * 1024)}MB`);
    }
    const result = await this.bulkUploadService.perform(organizationId, tableName, file?.buffer, environmentId);

    return decamelizeKeys({ result });
  }

  @InitFeature(FEATURE_KEY.EDIT_COLUMN)
  @Patch('/organizations/:organizationId/table/:tableName/column')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard, TjdbSchemaEditGuard)
  async editColumn(
    @Body() body: EditColumnRequestDto,
    @Param('organizationId') organizationId,
    @Param('tableName') tableName
  ) {
    const params = {
      table_name: tableName,
      column: body.column,
      foreign_key_id_to_delete: body.foreignKeyIdToDelete || '',
      migration_name: body.migration_name,
    };
    const result = await this.tableOperationsService.perform(organizationId, 'edit_column', params, undefined);
    return decamelizeKeys({ result });
  }

  @InitFeature(FEATURE_KEY.ADD_FOREIGN_KEY)
  @Post('/organizations/:organizationId/table/:tableName/foreignkey')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard, TjdbSchemaEditGuard)
  async createForeignKey(
    @Param('organizationId') organizationId,
    @Param('tableName') tableName,
    @Body() body: CreateForeignKeyRequestDto
  ) {
    const params = {
      table_name: tableName,
      foreign_keys: body.foreign_keys,
      shouldDestroyDbConnection: true,
      migration_name: body.migration_name,
    };
    const result = await this.tableOperationsService.perform(organizationId, 'create_foreign_key', params, undefined);
    return decamelizeKeys({ result });
  }

  @InitFeature(FEATURE_KEY.UPDATE_FOREIGN_KEY)
  @Put('/organizations/:organizationId/table/:tableName/foreignkey')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard, TjdbSchemaEditGuard)
  async updateForeignKey(
    @Param('organizationId') organizationId,
    @Param('tableName') tableName,
    @Body() body: UpdateForeignKeyRequestDto
  ) {
    const params = {
      table_name: tableName,
      foreign_key_id: body.foreign_key_id,
      foreign_keys: body.foreign_keys,
      migration_name: body.migration_name,
    };
    const result = await this.tableOperationsService.perform(organizationId, 'update_foreign_key', params, undefined);
    return decamelizeKeys({ result });
  }

  @InitFeature(FEATURE_KEY.DELETE_FOREIGN_KEY)
  @Delete('/organizations/:organizationId/table/:tableName/foreignkey/:foreignKeyId')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard, TjdbSchemaEditGuard)
  async deleteForeignKey(
    @Param('organizationId') organizationId,
    @Param('tableName') tableName,
    @Param('foreignKeyId') foreignKeyId: string,
    @Query() query: MigrationNameQueryDto
  ) {
    const params = {
      table_name: tableName,
      foreign_key_id: foreignKeyId,
      migration_name: query.migration_name,
    };
    const result = await this.tableOperationsService.perform(organizationId, 'delete_foreign_key', params, undefined);
    return decamelizeKeys({ result });
  }

  // Keys on :tableId, not :tableName like its neighbours — promote is an identity operation and a
  // display name is not one.
  @InitFeature(FEATURE_KEY.PROMOTE_TABLE)
  @Post('/organizations/:organizationId/table/:tableId/promote')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard)
  async promoteTable(
    @User() user: UserEntity,
    @Param('organizationId') organizationId: string,
    @Param('tableId') tableId: string,
    @Body() promoteTableDto: PromoteTableDto
  ) {
    const result = await this.promoteService.promote(user, organizationId, tableId, promoteTableDto.environment_id);
    return decamelizeKeys({ result });
  }

  @InitFeature(FEATURE_KEY.PROMOTE_TABLE_PREVIEW)
  @Get('/organizations/:organizationId/table/:tableId/promote/preview')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard)
  async previewPromoteTable(
    @User() user: UserEntity,
    @Param('organizationId') organizationId: string,
    @Param('tableId') tableId: string,
    @Query('environment_id', new ParseUUIDPipe()) environmentId: string
  ) {
    const result = await this.promoteService.previewPromote(user, organizationId, tableId, environmentId);
    return decamelizeKeys({ result });
  }

  // No licence gate here — repair is real logic in CE, not a promotion.
  @InitFeature(FEATURE_KEY.REPAIR_BASELINE)
  @Post('/organizations/:organizationId/table/:tableId/baseline/repair')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard)
  async repairBaseline(@Param('organizationId') organizationId: string, @Param('tableId') tableId: string) {
    const result = await this.environmentAssignmentService.repairBaseline(tableId, organizationId);
    return decamelizeKeys({ result });
  }

  // Org-wide, not scoped to a table — lists every relation currently blocked on baseline_error so a
  // "baseline report" view can point at all of them at once, repair links included.
  @InitFeature(FEATURE_KEY.BASELINE_REPORT)
  @Get('/organizations/:organizationId/baseline-report')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard)
  async baselineReport(@Param('organizationId') organizationId: string) {
    const result = await this.environmentAssignmentService.listBaselineErrors(organizationId);
    return decamelizeKeys({ result });
  }

  // Scoped to one table, unlike baseline-report — the full migration chain, per-environment applied
  // state (reusing computeMissingMigrations, not a second "applied" query), and this table's
  // baseline-skip reason if it has one.
  @InitFeature(FEATURE_KEY.TABLE_MIGRATIONS)
  @Get('/organizations/:organizationId/table/:tableId/migrations')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard)
  async tableMigrations(@Param('organizationId') organizationId: string, @Param('tableId') tableId: string) {
    const result = await this.environmentAssignmentService.getTableMigrations(tableId, organizationId);
    const whitelisted = instanceToPlain(
      plainToInstance(TableMigrationsResponseDto, result, { excludeExtraneousValues: true })
    );
    return decamelizeKeys({ result: whitelisted });
  }

  // A floor, not a "will break" count - only finds query references, in any non-stub version.
  // See InternalTableRepository.findDependents.
  @InitFeature(FEATURE_KEY.TABLE_DEPENDENTS)
  @Get('/organizations/:organizationId/table/:tableId/dependents')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard)
  async tableDependents(@Param('organizationId') organizationId: string, @Param('tableId') tableId: string) {
    const result = await this.environmentAssignmentService.getDependents(tableId, organizationId);
    // foreignKeyTables rides through as-is - the frontend's dependents warning reads it camelCase,
    // unlike every other key on this response.
    return decamelizeKeysExcept({ result }, ['foreignKeyTables']);
  }

  // Keys on :tableId, not :tableName like its neighbours, same reason promote does — this is an
  // identity operation, not a display-name one.
  @InitFeature(FEATURE_KEY.ADD_RAW_SQL_MIGRATION)
  @Post('/organizations/:organizationId/table/:tableId/migrations/sql')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard, TjdbSchemaEditGuard)
  async recordRawSqlMigration(
    @Param('organizationId') organizationId: string,
    @Param('tableId') tableId: string,
    @Body() rawSqlMigrationDto: RawSqlMigrationDto
  ) {
    const result = await this.rawSqlMigrationService.recordRawSqlMigration(organizationId, tableId, rawSqlMigrationDto);
    return decamelizeKeys({ result });
  }

  @InitFeature(FEATURE_KEY.REVERT_MIGRATION)
  @Post('/organizations/:organizationId/table/:tableId/migrations/:migrationId/revert')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard, TjdbSchemaEditGuard)
  async revertMigration(
    @Param('organizationId') organizationId: string,
    @Param('tableId') tableId: string,
    @Param('migrationId') migrationId: string,
    @Body() revertMigrationDto: RevertMigrationDto
  ) {
    const result = await this.rawSqlMigrationService.revert(organizationId, tableId, migrationId, revertMigrationDto);
    return decamelizeKeys({ result });
  }

  // Naming mirrors the sibling migrations/sql route, minus "migrations" — this isn't one: it's a
  // one-off DML action against whatever environment is currently open, not a tracked schema
  // migration step. Unlike Query Manager's SQL mode (also sqlExecution, unrestricted), this route
  // is locked to the table named in the URL — the SQL must address it as "{{self}}"; any other
  // table reference is rejected by seedDataSqlExecution.
  @InitFeature(FEATURE_KEY.SQL_EXECUTION)
  @Post('/organizations/:organizationId/table/:tableId/sql')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard)
  async sqlExecution(
    @Param('organizationId') organizationId: string,
    @Param('tableId') tableId: string,
    @Body() sqlExecutionDto: SqlExecutionDto
  ) {
    const result = await this.dataOperationsService.seedDataSqlExecution(
      organizationId,
      tableId,
      sqlExecutionDto.environment_id,
      sqlExecutionDto.sql
    );
    return decamelizeKeys({ result });
  }

  // PostgREST has no DEFAULT keyword in a PATCH, so "use the column default" for one cell goes through here.
  @InitFeature(FEATURE_KEY.SET_ROW_DEFAULT)
  @Post('/organizations/:organizationId/table/:tableId/rows/default')
  @UseGuards(JwtAuthGuard, OrganizationValidateGuard, FeatureAbilityGuard)
  async setRowDefault(
    @Param('organizationId') organizationId: string,
    @Param('tableId') tableId: string,
    @Body() setRowDefaultDto: SetRowDefaultDto
  ) {
    const result = await this.dataOperationsService.setCellToDefault(organizationId, tableId, setRowDefaultDto);
    return decamelizeKeys({ result });
  }
}
