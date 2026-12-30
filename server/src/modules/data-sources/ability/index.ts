import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Ability, AbilityBuilder, InferSubjects } from '@casl/ability';
import { AbilityFactory } from '@modules/app/ability-factory';
import { UserAllPermissions } from '@modules/app/types';
import { FEATURE_KEY } from '../constants';
import { DataSource } from '@entities/data_source.entity';
import { MODULES } from '@modules/app/constants/modules';
import { getTooljetEdition } from '@helpers/utils.helper';
import { TOOLJET_EDITIONS } from '@modules/app/constants';
import { dbTransactionWrap } from '@helpers/database.helper';
import { AppEnvironment } from '@entities/app_environments.entity';
import { DataSourceEnvironmentAccess, UserDataSourcePermissions } from '@modules/ability/types';

type Subjects = InferSubjects<typeof DataSource> | 'all';
export type FeatureAbility = Ability<[FEATURE_KEY, Subjects]>;

const environmentKey = (environment: AppEnvironment): keyof DataSourceEnvironmentAccess =>
  environment.isDefault ? 'production' : environment.priority === 1 ? 'development' : 'staging';

@Injectable()
export class FeatureAbilityFactory extends AbilityFactory<FEATURE_KEY, Subjects> {
  protected getSubjectType() {
    return DataSource;
  }

  protected async defineAbilityFor(
    can: AbilityBuilder<FeatureAbility>['can'],
    UserAllPermissions: UserAllPermissions,
    extractedMetadata: { moduleName: string; features: string[] },
    request?: any
  ): Promise<void> {
    // Data source permissions
    // EE - data source create/delete -> full access
    // CE - Admin - full access. builder -> use access
    const { superAdmin, isAdmin, userPermission, isBuilder } = UserAllPermissions;

    const resourcePermissions = userPermission?.[MODULES.GLOBAL_DATA_SOURCE];
    const isAllEditable = !!resourcePermissions?.isAllConfigurable;
    const isCanCreate = userPermission.dataSourceCreate;
    const isCanDelete = userPermission.dataSourceDelete;
    const isAllViewable = !!resourcePermissions?.isAllUsable;

    const dataSourceId = request?.tj_resource_id;
    const toolJetEdition = getTooljetEdition();
    // Oauth end points available to all
    // can(FEATURE_KEY.GET_OAUTH2_BASE_URL, DataSource);
    // OAuth URL generation resolves workspace secrets/constants into the returned URL,
    // so restrict it to users who can configure data sources — plain viewers/end-users
    // (who are denied the dedicated secret routes) must not reach secrets through it.
    const canConfigureDataSource =
      isAdmin ||
      superAdmin ||
      isBuilder ||
      isCanCreate ||
      isCanDelete ||
      isAllEditable ||
      !!resourcePermissions?.configurableDataSourceId?.length;
    if (canConfigureDataSource) {
      can(FEATURE_KEY.GET_OAUTH2_BASE_URL, DataSource);
    }
    can(FEATURE_KEY.AUTHORIZE, DataSource);
    if ((toolJetEdition === TOOLJET_EDITIONS.EE && superAdmin) || (toolJetEdition !== TOOLJET_EDITIONS.EE && isAdmin)) {
      can(FEATURE_KEY.QUERIES_DATASOURCE_LINKED_TO_MARKETPLACE_PLUGIN, DataSource);
    }

    if (isBuilder) {
      // Only builder can do scope change, Get call is there on app builder
      can([FEATURE_KEY.SCOPE_CHANGE, FEATURE_KEY.GET_FOR_APP, FEATURE_KEY.TEST_CONNECTION_SAMPLE_DB], DataSource);
    }

    if (isAdmin || superAdmin) {
      // Admin or super admin and do all operations
      can(
        [
          FEATURE_KEY.CREATE,
          FEATURE_KEY.GET,
          FEATURE_KEY.UPDATE,
          FEATURE_KEY.DELETE,
          FEATURE_KEY.GET_BY_ENVIRONMENT,
          FEATURE_KEY.TEST_CONNECTION,
          FEATURE_KEY.TEST_CONNECTION_SAMPLE_DB,
          FEATURE_KEY.SCOPE_CHANGE,
          FEATURE_KEY.GET_FOR_APP,
          FEATURE_KEY.QUERIES_LINKED_TO_DATASOURCE,
          FEATURE_KEY.VALIDATE_OPTIONS,
        ],
        DataSource
      );
      return;
    }

    if (isCanCreate) {
      // Create grants full management.
      can(
        [
          FEATURE_KEY.CREATE,
          FEATURE_KEY.GET,
          FEATURE_KEY.UPDATE,
          FEATURE_KEY.GET_BY_ENVIRONMENT,
          FEATURE_KEY.TEST_CONNECTION,
          FEATURE_KEY.TEST_CONNECTION_SAMPLE_DB,
          FEATURE_KEY.VALIDATE_OPTIONS,
        ],
        DataSource
      );
    }

    if (isCanDelete) {
      // Delete allows removal and its dependency check only — never UPDATE/configuration.
      can([FEATURE_KEY.GET, FEATURE_KEY.DELETE, FEATURE_KEY.QUERIES_LINKED_TO_DATASOURCE], DataSource);
    }

    const canUpdateHere =
      !extractedMetadata?.features?.some(
        (feature) => feature === FEATURE_KEY.UPDATE || feature === FEATURE_KEY.AUTHORIZE
      ) ||
      (await this.canConfigureInEnvironment(
        resourcePermissions,
        dataSourceId,
        request?.query?.environment_id,
        UserAllPermissions.user?.organizationId
      ));

    // No early return: a user who also has Configure still picks up UPDATE from the branches below.

    if (isAllEditable) {
      // All operations are available
      can(
        [
          FEATURE_KEY.GET,
          ...(canUpdateHere ? [FEATURE_KEY.UPDATE] : []),
          FEATURE_KEY.GET_BY_ENVIRONMENT,
          FEATURE_KEY.TEST_CONNECTION,
          FEATURE_KEY.TEST_CONNECTION_SAMPLE_DB,
          FEATURE_KEY.VALIDATE_OPTIONS,
        ],
        DataSource
      );
      return;
    }

    if (resourcePermissions?.configurableDataSourceId?.length) {
      can([FEATURE_KEY.GET], DataSource);

      if (dataSourceId && resourcePermissions?.configurableDataSourceId?.includes(dataSourceId)) {
        can(
          [
            ...(canUpdateHere ? [FEATURE_KEY.UPDATE] : []),
            FEATURE_KEY.GET_BY_ENVIRONMENT,
            FEATURE_KEY.TEST_CONNECTION,
            FEATURE_KEY.TEST_CONNECTION_SAMPLE_DB,
            FEATURE_KEY.VALIDATE_OPTIONS,
          ],
          DataSource
        );
      }
    }

    if (isAllViewable) {
      can(
        [
          FEATURE_KEY.GET_BY_ENVIRONMENT,
          FEATURE_KEY.GET,
          FEATURE_KEY.TEST_CONNECTION,
          FEATURE_KEY.TEST_CONNECTION_SAMPLE_DB,
          FEATURE_KEY.VALIDATE_OPTIONS,
        ],
        DataSource
      );
      return;
    }
    if (resourcePermissions.usableDataSourcesId?.length) {
      can([FEATURE_KEY.GET], DataSource);
      if (dataSourceId && resourcePermissions?.usableDataSourcesId?.includes(dataSourceId)) {
        can(
          [
            FEATURE_KEY.GET_BY_ENVIRONMENT,
            FEATURE_KEY.TEST_CONNECTION,
            FEATURE_KEY.TEST_CONNECTION_SAMPLE_DB,
            FEATURE_KEY.VALIDATE_OPTIONS,
          ],
          DataSource
        );
      }
      return;
    }

    // End users should only have read access to data sources for preview functionality
    if (userPermission?.isEndUser) {
      can([FEATURE_KEY.GET, FEATURE_KEY.GET_FOR_APP], DataSource);
      return;
    }
  }

  private async canConfigureInEnvironment(
    permissions: UserDataSourcePermissions | undefined,
    dataSourceId: string | undefined,
    environmentId: string | undefined,
    organizationId: string | undefined
  ): Promise<boolean> {
    // No environment access set (CE, or no multi-environment license) means no environment limit.
    if (!permissions?.environmentAccess) return true;
    const environment = await this.findEnvironment(environmentId, organizationId);
    if (!environment) return false;
    const key = environmentKey(environment);
    return !!(
      permissions.environmentAccess[key] || permissions.dataSourceSpecificEnvironmentAccess?.[dataSourceId]?.[key]
    );
  }

  // No id: the default environment, where the save lands.
  protected findEnvironment(id: string | undefined, organizationId: string): Promise<AppEnvironment | null> {
    return dbTransactionWrap((manager: EntityManager) =>
      manager.findOne(AppEnvironment, { where: id ? { id, organizationId } : { organizationId, isDefault: true } })
    );
  }
}
