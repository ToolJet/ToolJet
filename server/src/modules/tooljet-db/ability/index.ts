import { Injectable } from '@nestjs/common';
import { Ability, AbilityBuilder, InferSubjects } from '@casl/ability';
import { AbilityFactory } from '@modules/app/ability-factory';
import { FEATURE_KEY } from '../constants';
import { UserAllPermissions } from '@modules/app/types';
import { InternalTable } from '@entities/internal_table.entity';
import { EntityManager } from 'typeorm';
import { isEmpty } from 'lodash';
import { AbilityService } from '@modules/ability/interfaces/IService';

type Subjects = InferSubjects<typeof InternalTable> | 'all';
export type FeatureAbility = Ability<[FEATURE_KEY, Subjects]>;

@Injectable()
export class FeatureAbilityFactory extends AbilityFactory<FEATURE_KEY, Subjects> {
  constructor(
    protected manager: EntityManager,
    protected abilityService: AbilityService
  ) {
    super(abilityService);
  }

  protected getSubjectType() {
    return InternalTable;
  }

  protected async defineAbilityFor(
    can: AbilityBuilder<FeatureAbility>['can'],
    UserAllPermissions: UserAllPermissions,
    extractedMetadata: { moduleName: string; features: string[] },
    request?: any
  ): Promise<void> {
    const { superAdmin, isAdmin, userPermission, isBuilder } = UserAllPermissions;

    const requestContext = request;
    const organizationId =
      requestContext.headers['tj-workspace-id'] == 'null' ? null : requestContext.headers['tj-workspace-id'];
    const isUserLoggedin = !isEmpty(requestContext.user) && !isEmpty(organizationId);

    // Instance-wide switch: only admins may change ToolJet Database schema, regardless of group permissions.
    // The flag deliberately leaves proxy access alone: app code (e.g. RunJS) calls the proxy directly.
    const isEditRestrictedToAdmins = process.env.TOOLJET_DB_DISABLE_BUILDER_EDIT === 'true' && !(superAdmin || isAdmin);

    if (superAdmin || isAdmin || (userPermission.tjdbCRUD && !isEditRestrictedToAdmins)) {
      can(
        [
          FEATURE_KEY.CREATE_TABLE,
          FEATURE_KEY.DROP_TABLE,
          FEATURE_KEY.ADD_COLUMN,
          FEATURE_KEY.DROP_COLUMN,
          FEATURE_KEY.RENAME_TABLE,
          FEATURE_KEY.EDIT_COLUMN,
          FEATURE_KEY.ADD_FOREIGN_KEY,
          FEATURE_KEY.UPDATE_FOREIGN_KEY,
          FEATURE_KEY.DELETE_FOREIGN_KEY,
          FEATURE_KEY.PROMOTE_TABLE,
          FEATURE_KEY.PROMOTE_TABLE_PREVIEW,
          FEATURE_KEY.REPAIR_BASELINE,
          FEATURE_KEY.BASELINE_REPORT,
          FEATURE_KEY.ADD_RAW_SQL_MIGRATION,
          FEATURE_KEY.REVERT_MIGRATION,
        ],
        InternalTable
      );
    }
    if (superAdmin || isAdmin || (isBuilder && !isEditRestrictedToAdmins)) {
      can([FEATURE_KEY.BULK_UPLOAD, FEATURE_KEY.SQL_EXECUTION], InternalTable);
    }

    // Raw proxy access serves the dashboard and the App Builder editor (admins, builders, table editors).
    // App queries - released, public or not - reach PostgREST in-process (PostgrestProxyService.perform).
    if (isUserLoggedin && (isAdmin || isBuilder || userPermission.tjdbCRUD)) {
      can([FEATURE_KEY.PROXY_POSTGREST], InternalTable);
    }

    // Viewing table metadata is a builder/admin action, not for end-users.
    if (superAdmin || isAdmin || isBuilder || userPermission.tjdbCRUD) {
      can(
        [FEATURE_KEY.VIEW_TABLE, FEATURE_KEY.VIEW_TABLES, FEATURE_KEY.TABLE_MIGRATIONS, FEATURE_KEY.TABLE_DEPENDENTS],
        InternalTable
      );
    }
  }
}
