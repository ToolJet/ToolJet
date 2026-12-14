import { DynamicModule } from '@nestjs/common';
import { InjectEntityManager, TypeOrmModule } from '@nestjs/typeorm';
import { EntityManager } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { Logger } from 'nestjs-pino';
import { Credential } from '../../../src/entities/credential.entity';
import { InternalTable } from 'src/entities/internal_table.entity';
import { AppUser } from 'src/entities/app_user.entity';
import { InternalTableRelation } from 'src/entities/internal_table_relation.entity';
import { InternalTableMigration } from 'src/entities/internal_table_migration.entity';
import { InternalTableMigrationApplication } from 'src/entities/internal_table_migration_application.entity';
import { TableCountGuard } from '@modules/licensing/guards/table.guard';
import { AbilityUtilService } from '@modules/ability/util.service';
import { RolesRepository } from '@modules/roles/repository';
import { FeatureAbilityFactory } from './ability';
import { SubModule } from '@modules/app/sub-module';
import { AppEnvironmentsModule } from '@modules/app-environments/module';
import { InternalTableRepository } from './repository';
import { GitSyncConfigsModule } from '@modules/git-sync-configs/module';
import { GitSyncConfigsUtilService as BaseGitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';
import { TjdbSchemaCreateGuard, TjdbSchemaEditGuard } from './guards/tjdb-schema-edit.guard';

export class TooljetDbModule extends SubModule {
  constructor(
    private logger: Logger,
    private configService: ConfigService,
    @InjectEntityManager('tooljetDb')
    private readonly tooljetDbManager: EntityManager
  ) {
    super();
  }

  static async register(configs?: { IS_GET_CONTEXT: boolean }, isMainImport: boolean = false): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const {
      TooljetDbController,
      TooljetDbTableOperationsService,
      TooljetDbBulkUploadService,
      TooljetDbUtilService,
      TooljetDbDataOperationsService,
      TooljetDbImportExportService,
      PostgrestProxyService,
      TooljetDbRelationResolverService,
      TooljetDbMigrationRecorderService,
      TooljetDbMigrationSqlCompilerService,
      TooljetDbEnvironmentAssignmentService,
      TooljetDbPromoteService,
      TooljetDbRawSqlMigrationService,
    } = await this.getProviders(configs, 'tooljet-db', [
      'controller',
      'services/tooljet-db-table-operations.service',
      'services/tooljet-db-bulk-upload.service',
      'services/tooljet-db-util.service',
      'services/tooljet-db-data-operations.service',
      'services/tooljet-db-import-export.service',
      'services/postgrest-proxy.service',
      'services/relation-resolver.service',
      'services/tooljet-db-migration-recorder.service',
      'services/tooljet-db-migration-sql-compiler.service',
      'services/tooljet-db-environment-assignment.service',
      'services/tooljet-db-promote.service',
      'services/tooljet-db-raw-sql-migration.service',
    ]);

    // The schema guards inject the base class. EE modules provide the EE subclass under its own token, so
    // alias the base token to whichever class this edition resolved.
    const { GitSyncConfigsUtilService } = await this.getProviders(configs, 'git-sync-configs', ['util.service']);
    const gitSyncConfigsUtilServiceAlias =
      GitSyncConfigsUtilService === BaseGitSyncConfigsUtilService
        ? []
        : [{ provide: BaseGitSyncConfigsUtilService, useExisting: GitSyncConfigsUtilService }];

    return this.cacheModule(cacheKey, {
      module: TooljetDbModule,
      imports: [
        TypeOrmModule.forFeature([
          Credential,
          InternalTable,
          AppUser,
          InternalTableRelation,
          InternalTableMigration,
          InternalTableMigrationApplication,
        ]),
        AppEnvironmentsModule.register(configs),
        await GitSyncConfigsModule.register(configs),
      ],
      controllers: isMainImport ? [TooljetDbController] : [],
      providers: [
        AbilityUtilService,
        RolesRepository,
        InternalTableRepository,
        TooljetDbTableOperationsService,
        TooljetDbBulkUploadService,
        TooljetDbUtilService,
        TooljetDbDataOperationsService,
        TooljetDbImportExportService,
        PostgrestProxyService,
        TooljetDbRelationResolverService,
        TooljetDbMigrationRecorderService,
        TooljetDbMigrationSqlCompilerService,
        TooljetDbEnvironmentAssignmentService,
        TooljetDbPromoteService,
        TooljetDbRawSqlMigrationService,
        TableCountGuard,
        TjdbSchemaCreateGuard,
        TjdbSchemaEditGuard,
        ...gitSyncConfigsUtilServiceAlias,
        FeatureAbilityFactory,
      ],
      exports: [
        TooljetDbTableOperationsService,
        TooljetDbBulkUploadService,
        TooljetDbUtilService,
        TooljetDbDataOperationsService,
        TooljetDbImportExportService,
        TooljetDbRelationResolverService,
        TooljetDbMigrationRecorderService,
        TooljetDbMigrationSqlCompilerService,
        TooljetDbEnvironmentAssignmentService,
      ],
    });
  }
}
