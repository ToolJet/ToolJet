import { Injectable } from '@nestjs/common';
import { Ability, AbilityBuilder, InferSubjects } from '@casl/ability';
import { AbilityFactory } from '@modules/app/ability-factory';
import { FEATURE_KEY } from '../constants';
import { UserAllPermissions } from '@modules/app/types';
import { InternalTable } from '@entities/internal_table.entity';
import { EntityManager } from 'typeorm';
import { isEmpty } from 'lodash';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { DataQuery } from '@entities/data_query.entity';
import { MODULES } from '@modules/app/constants/modules';
import { UserTooljetDbPermissions } from '@modules/ability/types';
import { extractTableRefs } from '../helpers/postgrest-url-refs';

// The only proxy methods each ToolJet Database query operation uses.
const PROXY_METHODS_BY_OPERATION: Record<string, string[]> = {
  list_rows: ['GET', 'HEAD'],
  create_row: ['POST'],
  update_rows: ['PATCH'],
  delete_rows: ['DELETE'],
};

// A data query opens the proxy only for its own table and its own operation.
function isProxyRequestWithinDataQuery(request, dataQuery: DataQuery): boolean {
  const { operation, table_id: tableId } = (dataQuery?.options ?? {}) as Record<string, string>;
  if (!tableId || !PROXY_METHODS_BY_OPERATION[operation]?.includes(request?.method)) return false;

  let url: string;
  try {
    url = decodeURIComponent(request.originalUrl ?? request.url ?? '');
  } catch {
    return false;
  }
  // Name placeholders resolve to tables after this check, so they are refused outright.
  if (url.includes('${')) return false;

  const proxyTarget = url.match(/\/proxy(\/[^?]*)(\?.*)?$/);
  if (!proxyTarget) return false;
  const { path, embedded } = extractTableRefs(proxyTarget[1] + (proxyTarget[2] ?? ''));
  return path === tableId && embedded.every((embeddedTableId) => embeddedTableId === tableId);
}

type Subjects = InferSubjects<typeof InternalTable> | 'all';
export type FeatureAbility = Ability<[FEATURE_KEY, Subjects]>;

const TABLE_EDIT_FEATURES = [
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
  FEATURE_KEY.ADD_RAW_SQL_MIGRATION,
  FEATURE_KEY.REVERT_MIGRATION,
  FEATURE_KEY.BULK_UPLOAD,
  FEATURE_KEY.SQL_EXECUTION,
];

const READ_METHODS = ['GET', 'HEAD', 'OPTIONS'];

// A foreign key constrains the table it points at, so these need Build with on every referenced table.
const LINKING_FEATURES = [
  FEATURE_KEY.CREATE_TABLE,
  FEATURE_KEY.ADD_COLUMN,
  FEATURE_KEY.ADD_FOREIGN_KEY,
  FEATURE_KEY.UPDATE_FOREIGN_KEY,
];

export function referencedTableNames(features: string[], body: { foreign_keys?: unknown } | undefined): string[] {
  if (!features.some((feature) => LINKING_FEATURES.includes(feature as FEATURE_KEY))) return [];
  const foreignKeys = Array.isArray(body?.foreign_keys) ? body.foreign_keys : [];
  return foreignKeys
    .map((fk: { referenced_table_name?: unknown }) => fk?.referenced_table_name)
    .filter((name): name is string => typeof name === 'string' && name.length > 0);
}

// Only these requests read the per-table permissions, so only they load them.
export function needsTableEdit(features: string[], method: string): boolean {
  if (features.includes(FEATURE_KEY.PROXY_POSTGREST)) return !READ_METHODS.includes(method);
  return features.some((feature) => TABLE_EDIT_FEATURES.includes(feature as FEATURE_KEY));
}

export function canUseTooljetDbTable(permissions: UserTooljetDbPermissions | undefined, tableId: string): boolean {
  if (!permissions) return false;
  return permissions.isAllUsable || permissions.usableTablesId.includes(tableId);
}

export function canEditTooljetDbTable(permissions: UserTooljetDbPermissions | undefined, tableId?: string): boolean {
  if (!permissions) return false;
  return permissions.isAllEditable || (!!tableId && permissions.editableTablesId.includes(tableId));
}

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
    const dataQueryId = requestContext.headers['data-query-id'];
    const organizationId =
      requestContext.headers['tj-workspace-id'] == 'null' ? null : requestContext.headers['tj-workspace-id'];

    let dataQuery: DataQuery;
    if (!isEmpty(dataQueryId)) {
      dataQuery = await this.manager.findOne(DataQuery, {
        where: { id: dataQueryId },
        relations: ['apps', 'appVersion'],
      });
    }
    // Every app type carries is_public on its own app_versions row.
    const isQueryPublic = dataQuery?.appVersion?.isPublic;
    const isPublicAppRequest = isEmpty(organizationId) && !isEmpty(dataQuery) && isQueryPublic;
    const isUserLoggedin = !isEmpty(requestContext.user) && !isEmpty(organizationId);
    const orgMismatch = !isEmpty(dataQuery) && dataQuery?.app?.organizationId !== organizationId;

    // Instance-wide switch: only admins may change ToolJet Database schema, regardless of group permissions.
    // The flag deliberately leaves proxy access alone: app code (e.g. RunJS) calls the proxy directly.
    const isEditRestrictedToAdmins = process.env.TOOLJET_DB_DISABLE_BUILDER_EDIT === 'true' && !(superAdmin || isAdmin);

    const isGranted = (groupPermission: boolean) =>
      superAdmin || isAdmin || (groupPermission && !isEditRestrictedToAdmins);

    const tablePermissions = userPermission[MODULES.TOOLJET_DATABASE];
    const canLinkReferencedTables =
      superAdmin ||
      isAdmin ||
      (requestContext.tj_referenced_table_ids ?? []).every((id: string) => canUseTooljetDbTable(tablePermissions, id));
    const withLinking = (features: FEATURE_KEY[]) =>
      canLinkReferencedTables ? features : features.filter((feature) => !LINKING_FEATURES.includes(feature));

    if (isGranted(userPermission.tjdbCreate)) {
      can(withLinking([FEATURE_KEY.CREATE_TABLE]), InternalTable);
    }
    if (isGranted(userPermission.tjdbDelete)) {
      can([FEATURE_KEY.DROP_TABLE], InternalTable);
    }
    const hasTableEditGrant =
      superAdmin ||
      isAdmin ||
      // Edit is a builder right; an end user never gets it, whatever rows its groups hold.
      (isBuilder && canEditTooljetDbTable(tablePermissions, requestContext.tj_resource_id));
    if (hasTableEditGrant && !isEditRestrictedToAdmins) {
      can(withLinking(TABLE_EDIT_FEATURES), InternalTable);
    }

    // Non-builder access to the proxy requires a resolved in-workspace data query.
    // `!orgMismatch` alone failed open (false when no data query is resolved).
    const isValidDataQueryForOrg = !isEmpty(dataQuery) && !orgMismatch;

    const isWithinDataQuery = isProxyRequestWithinDataQuery(requestContext, dataQuery);

    if (isPublicAppRequest && isWithinDataQuery) {
      can([FEATURE_KEY.PROXY_POSTGREST], InternalTable);
    }

    // RunJS compatibility opt-in. Signed-in workspace members can read and write tables through
    // the proxy without a workspace data query. A builder's row change still needs Edit on the table.
    const isLegacyProxyCompat = process.env.TOOLJET_DB_PROXY_LEGACY_COMPAT === 'true';

    // With compatibility disabled, an end user needs an in-workspace data query, else raw access to every table.
    const isRowChange = !READ_METHODS.includes(requestContext.method);
    const canUseProxy =
      superAdmin || isAdmin || isBuilder
        ? !isRowChange || hasTableEditGrant
        : userPermission.tjdbCRUD || isLegacyProxyCompat || (isValidDataQueryForOrg && isWithinDataQuery);
    if (isUserLoggedin && canUseProxy) {
      can([FEATURE_KEY.PROXY_POSTGREST], InternalTable);
      // End users reach the proxy only as a query run, so "Restrict query run" applies.
      requestContext.tj_check_run_restrict = !(superAdmin || isAdmin || isBuilder);
    }

    // The same opt-in lets signed-in members list tables and read a table's schema, which RunJS
    // code needs to discover table ids and columns for the proxy. Migrations and dependents stay
    // builder/admin only.
    if (isUserLoggedin && isLegacyProxyCompat) {
      can([FEATURE_KEY.VIEW_TABLES, FEATURE_KEY.VIEW_TABLE], InternalTable);
    }

    // Viewing table metadata is a builder/admin action, not for end-users.
    if (superAdmin || isAdmin || isBuilder || userPermission.tjdbCRUD) {
      can(
        [
          FEATURE_KEY.VIEW_TABLE,
          FEATURE_KEY.VIEW_TABLES,
          FEATURE_KEY.TABLE_MIGRATIONS,
          FEATURE_KEY.TABLE_DEPENDENTS,
          FEATURE_KEY.BASELINE_REPORT,
        ],
        InternalTable
      );
    }
  }
}
