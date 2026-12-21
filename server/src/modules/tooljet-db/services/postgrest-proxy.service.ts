import { BadRequestException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { isEmpty } from 'lodash';
import { EntityManager, In, QueryFailedError } from 'typeorm';
import { InternalTable } from 'src/entities/internal_table.entity';
import * as proxy from 'express-http-proxy';
import type { RequestHandler } from 'express';
import * as jwt from 'jsonwebtoken';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import got from 'got';
import { TooljetDbTableOperationsService } from './tooljet-db-table-operations.service';
import { TooljetDbRelationResolverService, tableNotInEnvironmentMessage } from './relation-resolver.service';
import { isSQLModeDisabled, validateTjdbJSONBColumnInputs } from 'src/helpers/tooljet_db.helper';
import { QueryError } from '@modules/data-sources/types';
import { PostgrestError, TooljetDatabaseError, TooljetDbActions } from '../types';
import { maybeSetSubPath } from '@helpers/utils.helper';
import { extractTableRefs, rewriteTableRefs } from '../helpers/postgrest-url-refs';
import { TJDB_NOTICE_DATA_IN_HIGHER_ENVIRONMENT, TJDB_NOTICE_HEADER } from '../constants';

@Injectable()
export class PostgrestProxyService {
  constructor(
    protected readonly manager: EntityManager,
    protected readonly configService: ConfigService,
    protected eventEmitter: EventEmitter2,
    protected tableOperationsService: TooljetDbTableOperationsService,
    protected relationResolverService: TooljetDbRelationResolverService
  ) {}

  // NOTE: This method forwards request directly to PostgREST Using express middleware
  // If additional functionalities from http proxy isn't used, we can deprecate this
  // and start explicitly making request and handle the responses accordingly
  async proxy(req, res, next) {
    const organizationId = req.headers['tj-workspace-id'] || req.dataQuery?.app?.organizationId;

    if (req.method === 'POST') {
      const rowsToAdd = Array.isArray(req.body) ? req.body.length : 1;
      if ((await this.tableOperationsService.getRemainingRowCapacity(organizationId)) < rowsToAdd) {
        throw new HttpException("You've reached your limit of rows in ToolJet database tables. Upgrade for more.", 451);
      }
    }

    const { dbUser, dbSchema } = isSQLModeDisabled()
      ? {
          dbUser: this.configService.get<string>('TOOLJET_DB_USER'),
          dbSchema: 'public',
        }
      : {
          dbUser: `user_${organizationId}`,
          dbSchema: `workspace_${organizationId}`,
        };

    const authToken = 'Bearer ' + this.signJwtPayload(dbUser);

    const requestedAccept = req.headers['accept'];
    req.url = await this.replaceTableNamesAtPlaceholder(req.url, organizationId);
    req.headers = {};
    req.headers['Authorization'] = authToken;
    // https://postgrest.org/en/v12/references/api/preferences.html#prefer-header
    req.headers['Prefer'] = `count=exact, return=representation`;
    const isRead = ['GET', 'HEAD'].includes(req.method);
    if (isRead) req.headers['Accept-Profile'] = dbSchema;
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)) req.headers['Content-Profile'] = dbSchema;
    // PostgREST renders text/csv natively; everything else stays JSON. Allowlisted rather than
    // passed through, so an arbitrary client Accept can't reshape the proxy's responses.
    if (requestedAccept === 'text/csv') req.headers['Accept'] = 'text/csv';

    res.set('Access-Control-Expose-Headers', `Content-Range, ${TJDB_NOTICE_HEADER}`);

    // environment_id rides the querystring on this route (the editor's direct /proxy/* passthrough
    // has no other channel for it) and must never reach PostgREST itself, or it's forwarded as a
    // column filter. Strip it before replaceUrlForPostgrest/resolveAndRewrite see the url.
    const { url: strippedUrl, environmentId: requestedEnvironmentId } = extractAndStripEnvironmentId(req.url);
    // branch_id feeds the schema-edit guard through the auth layer only; PostgREST would read it as a filter.
    req.url = stripBranchId(strippedUrl);

    // With compatibility enabled, use the licensed workspace default or development when the
    // request omits environment_id.
    const environmentId =
      requestedEnvironmentId ??
      (process.env.TOOLJET_DB_PROXY_LEGACY_COMPAT === 'true'
        ? await this.relationResolverService.defaultEnvironmentIdFor(organizationId)
        : undefined);

    // replaceUrlForPostgrest strips the /api/tooljet-db/proxy prefix — resolveAndRewrite is
    // written against the bare `/<uuid>?...` form (see its own doc comment).
    const {
      url: rewrittenUrl,
      tableInfo,
      dataAboveDevelopment,
    } = await this.resolveAndRewrite(replaceUrlForPostgrest(req.url), organizationId, environmentId, isRead);
    req.url = rewrittenUrl;
    req.headers['tableInfo'] = tableInfo;
    if (dataAboveDevelopment) res.set(TJDB_NOTICE_HEADER, TJDB_NOTICE_DATA_IN_HIGHER_ENVIRONMENT);

    if (['PATCH', 'POST'].includes(req.method)) {
      const { path: resolvedTableId } = extractTableRefs(rewrittenUrl);
      req.body = await this.validateJSONBInputs(organizationId, tableInfo[resolvedTableId], req.body, environmentId);
    }

    return this.httpProxy(req, res, next);
  }

  /**
   * Handles the TJDB request from Query Builder
   * @param url
   * @param method
   * @param headers
   * @param body
   * @returns
   */
  async perform(
    url: string,
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    headers: Record<string, any>,
    body: Record<string, any>,
    environmentId: string | undefined
  ) {
    // Outside the try: NotFoundException/BadRequestException from resolveAndRewrite must
    // propagate as-is. The catch below is shaped for `got`'s HTTP error (error.response.rawBody)
    // and would throw a masking TypeError if a Nest HttpException reached it instead.
    const updatedPath = replaceUrlForPostgrest(url);
    const { url: rewrittenPath, tableInfo } = await this.resolveAndRewrite(
      updatedPath,
      headers['tj-workspace-id'],
      environmentId
    );

    try {
      const { dbUser, dbSchema } = isSQLModeDisabled()
        ? {
            dbUser: this.configService.get<string>('TOOLJET_DB_USER'),
            dbSchema: 'public',
          }
        : {
            dbUser: `user_${headers['tj-workspace-id']}`,
            dbSchema: `workspace_${headers['tj-workspace-id']}`,
          };

      const authToken = 'Bearer ' + this.signJwtPayload(dbUser);
      let postgrestUrl = (this.configService.get<string>('PGRST_HOST') || 'http://localhost:3001') + rewrittenPath;

      if (!postgrestUrl.startsWith('http://') && !postgrestUrl.startsWith('https://')) {
        postgrestUrl = 'http://' + postgrestUrl;
      }

      headers['tableinfo'] = tableInfo; // lowercase key — the error handler reads it below via error.options.headers.tableinfo

      if (['PATCH', 'POST'].includes(method)) {
        const { path: resolvedTableId } = extractTableRefs(rewrittenPath);
        body = await this.validateJSONBInputs(
          headers['tj-workspace-id'],
          tableInfo[resolvedTableId],
          body,
          environmentId
        );
      }

      const reqHeaders = {
        ...headers,
        Authorization: authToken,
        Prefer: 'count=exact, return=representation',
        ...(['GET', 'HEAD'].includes(method) && { 'Accept-Profile': dbSchema }),
        ...(['POST', 'PATCH', 'PUT', 'DELETE'].includes(method) && { 'Content-Profile': dbSchema }),
      };

      const response = await got(postgrestUrl, {
        method,
        headers: reqHeaders,
        responseType: 'json',
        throwHttpErrors: true,
        ...(!isEmpty(body) && { body: JSON.stringify(body) }),
      });

      return response.body;
    } catch (error) {
      const unavailable = toPostgrestUnavailable(error);
      if (unavailable) throw unavailable;

      if (!isEmpty(error.response?.rawBody) && (error.response.statusCode < 200 || error.response.statusCode >= 300)) {
        const postgrestResponse = JSON.parse(error.response.rawBody.toString().toString('utf8'));
        const errorMessage = postgrestResponse.message;
        const errorContext: {
          origin: TooljetDbActions;
          internalTables: { id: string; tableName: string }[];
        } = {
          origin: 'proxy_postgrest',
          internalTables: Object.entries(error.options.headers.tableinfo).map(([key, value]) => ({
            id: key,
            tableName: value as string,
          })),
        };
        const errorObj = new QueryFailedError(postgrestResponse, [], new PostgrestError(postgrestResponse));

        const tooljetDbError = new TooljetDatabaseError(errorMessage, errorContext, errorObj);
        throw new QueryError(tooljetDbError.toString(), { code: tooljetDbError.code }, {});
      }

      throw new QueryError('Query could not be completed', error.message, { message: error.message });
    }
  }

  /**
   * The single tenancy gate for both entry points. Ownership decides first: a uuid owned by this
   * workspace but absent from the requested (environment, branch) is a 404 in every position — it
   * exists, just not here yet. Only once ownership is ruled out do positions decide the status code:
   * an unowned uuid in the PATH is a table that does not exist here (404); an unresolvable uuid in
   * the QUERYSTRING is a malformed request that must never reach PostgREST (400). Nothing is ever
   * forwarded unrewritten.
   *
   * `url` must already be in the bare `/<uuid>?...` form (prefix stripped) — extractTableRefs
   * anchors the path match to the whole string, so a caller must strip `/api/tooljet-db/proxy`
   * (via replaceUrlForPostgrest) before calling this.
   */
  protected async resolveAndRewrite(
    url: string,
    organizationId: string,
    environmentId: string | undefined,
    readOnly = false
  ): Promise<{ url: string; tableInfo: Record<string, string>; dataAboveDevelopment: boolean }> {
    const { path, embedded } = extractTableRefs(url);
    if (!path) throw new NotFoundException('Table not found');

    const { relations: resolved, dataAboveDevelopment } = await this.relationResolverService.resolveWithNotice(
      organizationId,
      [path, ...embedded],
      environmentId,
      undefined,
      { readOnly }
    );

    const missing = [path, ...embedded].filter((id) => !resolved.has(id));
    if (missing.length) {
      // Omission conflates two answers: not owned by this workspace (tenancy), or owned but not
      // promoted into this (environment, branch). Only the second is a 404 in every position.
      const owned = await this.manager.find(InternalTable, {
        where: { organizationId, id: In(missing) },
        select: ['id', 'tableName'],
      });
      const ownedNamesById = new Map(owned.map((table) => [table.id, table.tableName]));

      const unpromoted = missing.filter((id) => ownedNamesById.has(id));
      if (unpromoted.length) {
        throw new NotFoundException(tableNotInEnvironmentMessage(unpromoted.map((id) => ownedNamesById.get(id))));
      }

      // Not owned: keep the positional rule the fail-closed spec already pins.
      if (!resolved.has(path)) throw new NotFoundException('Table not found');
      throw new BadRequestException(`Unknown table reference: ${missing.join(', ')}`);
    }

    const internalTables = await this.manager.find(InternalTable, {
      where: { organizationId, id: In([path, ...embedded]) },
    });

    // Keyed by RELATION id, not logical id: PostgREST error messages name the relation, and
    // TooljetDatabaseError maps those ids back to human names for the user.
    const tableInfo = internalTables.reduce(
      (acc, table) => ({ ...acc, [resolved.get(table.id)]: table.tableName }),
      {}
    );

    return { url: rewriteTableRefs(url, resolved), tableInfo, dataAboveDevelopment };
  }

  protected decorateProxyResponse(proxyRes, proxyResData, userReq, _userRes) {
    if (proxyRes.statusCode < 200 || proxyRes.statusCode >= 300) {
      const postgrestResponse = Buffer.isBuffer(proxyResData)
        ? JSON.parse(proxyResData.toString('utf8'))
        : proxyResData;

      // PostgREST can return an empty object while its schema cache reloads after CREATE TABLE.
      // Keep the explicit rejection visible to clients; an undefined message crashes the error
      // formatter and leaves the insert hanging with an ambiguous outcome.
      const errorMessage =
        postgrestResponse.message ||
        (proxyRes.statusCode === 404
          ? 'Could not find the table in the PostgREST schema cache. Please retry.'
          : `PostgREST rejected this request (HTTP ${proxyRes.statusCode}).`);
      postgrestResponse.message = errorMessage;
      const errorContext: {
        origin: TooljetDbActions;
        internalTables: { id: string; tableName: string }[];
      } = {
        origin: 'proxy_postgrest',
        internalTables: Object.entries(userReq.headers.tableInfo).map(([key, value]) => ({
          id: key,
          tableName: value as string,
        })),
      };
      const errorObj = new QueryFailedError(postgrestResponse, [], new PostgrestError(postgrestResponse));

      throw new TooljetDatabaseError(errorMessage, errorContext, errorObj);
    }

    return proxyResData;
  }

  protected httpProxy: RequestHandler = proxy(this.configService.get<string>('PGRST_HOST') || 'http://localhost:3001', {
    proxyErrorHandler: (err, _res, next) => next(toPostgrestUnavailable(err) ?? err),
    proxyReqPathResolver: function (req) {
      return replaceUrlForPostgrest(req.url);
    },
    userResDecorator: (proxyRes, proxyResData, userReq, userRes) =>
      this.decorateProxyResponse(proxyRes, proxyResData, userReq, userRes),
  });

  protected signJwtPayload(role: string) {
    const payload = { role };
    const secretKey = this.configService.get<string>('PGRST_JWT_SECRET');
    // No iat: PostgREST rejects a token issued "in the future" by its own clock, which a token signed
    // in the same second can be. The short expiry is all that bounds this token.
    const token = jwt.sign(payload, secretKey, {
      algorithm: 'HS256',
      expiresIn: '1m',
      noTimestamp: true,
    });

    return token;
  }

  // The table names are wrapped inside placeholder ${}
  // Example:
  // /proxy/${actors}?select=first_name,last_name,${films}(title)
  // to
  // /proxy/table-id-1?select=first_name,last_name,table-id-2(title)
  async replaceTableNamesAtPlaceholder(url: string, organizationId: string) {
    const urlToReplace = decodeURIComponent(url);
    const placeHolders = urlToReplace.match(/\$\{.+\}/g);

    if (isEmpty(placeHolders)) return url;

    const requestedtableNames = placeHolders.map((placeHolder) => placeHolder.slice(2, -1));
    const internalTables = await this.findOrFailAllInternalTableFromTableNames(requestedtableNames, organizationId);
    const internalTableNametoIdMap = requestedtableNames.reduce((acc, tableName) => {
      return {
        ...acc,
        [tableName]: internalTables.find((table) => table.tableName === tableName).id,
      };
    }, {});

    return this.replacePlaceholdersInUrlWithTableIds(internalTableNametoIdMap, requestedtableNames, urlToReplace);
  }

  protected replacePlaceholdersInUrlWithTableIds(
    internalTableNametoIdMap: { [x: string]: string },
    tableNames: Array<string>,
    url: string
  ) {
    let urlBeingReplaced = url;

    tableNames.forEach(
      (tableName) =>
        (urlBeingReplaced = urlBeingReplaced.replace('${' + tableName + '}', internalTableNametoIdMap[tableName]))
    );

    return urlBeingReplaced;
  }

  async findOrFailAllInternalTableFromTableNames(requestedTableNames: Array<string>, organizationId: string) {
    const internalTables = await this.manager.find(InternalTable, {
      where: {
        organizationId,
        tableName: In(requestedTableNames),
      },
    });

    const obtainedTableNames = internalTables.map((t) => t.tableName);
    const tableNamesNotInOrg = requestedTableNames.filter((tableName) => !obtainedTableNames.includes(tableName));

    if (isEmpty(tableNamesNotInOrg)) return internalTables;

    throw new NotFoundException('Internal table not found: ' + tableNamesNotInOrg);
  }

  /**
   * The request body with its JSONB values parsed. A list of rows (a bulk insert) stays a list and each row is checked:
   * spread into an object, it reached PostgREST as columns "0", "1", ... and every bulk insert through the proxy failed.
   */
  protected async validateJSONBInputs(organizationId, tableName, body, environmentId: string | undefined) {
    const tableDetails = await this.tableOperationsService.perform(
      organizationId,
      'view_table',
      {
        table_name: tableName,
      },
      environmentId
    );

    const jsonbColumns = tableDetails.columns
      .filter((column) => column.data_type === 'jsonb')
      .map((column) => column.column_name);

    if (!jsonbColumns.length) return body;
    const validateRow = (row) => {
      const { inValidValueColumnsList: inValidJsonbColumns, updatedRequestBody } = validateTjdbJSONBColumnInputs(
        jsonbColumns,
        row
      );
      if (inValidJsonbColumns.length) {
        throw new HttpException(
          `Expected JSON values in the following columns : ${inValidJsonbColumns.join(', ')}`,
          400
        );
      }
      return { ...row, ...updatedRequestBody };
    };
    return Array.isArray(body) ? body.map(validateRow) : validateRow(body);
  }
}

const PGRST_UNREACHABLE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENOTFOUND',
  'EAI_AGAIN',
]);

// Node reports a refused connection as an AggregateError with an empty `message`, so without this
// the client gets a 500 and a blank error. Returns undefined for errors that are not a connection failure.
export function toPostgrestUnavailable(error: unknown): HttpException | undefined {
  const code = (error as { code?: string })?.code;
  if (!code || !PGRST_UNREACHABLE_CODES.has(code)) return undefined;
  return new HttpException(
    `ToolJet Database service (PostgREST) is unreachable (${code}). Contact your super admin.`,
    503
  );
}

// Nothing reserves this name for TJDB table columns, so a table can legitimately have a column
// called `environment_id` too. PostgREST's own filter syntax always prefixes a value with an
// operator (`eq.`, `gt.`, `in.(...)`, `is.null`, ...) - there is no bare `column=value` shorthand -
// so a value that isn't a plain uuid can never be a real environment id, only a column filter that
// happens to share the reserved name. This is what tells the two apart.
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Pulls `environment_id` off the querystring and returns the url with it removed. Surgical
// find-and-remove on the raw pairs, not a URLSearchParams round-trip — a full parse/reserialize
// would re-percent-encode PostgREST operator syntax (`in.(1,2,3)`, `select=a,b`) that's valid
// unescaped on the wire today, silently changing every other param in the process.
export function extractAndStripEnvironmentId(url: string): { url: string; environmentId: string | undefined } {
  const [path, queryString] = url.split('?');
  if (!queryString) return { url, environmentId: undefined };

  let environmentId: string | undefined;
  const remaining = queryString.split('&').filter((pair) => {
    const [key, value] = pair.split('=');
    if (decodeURIComponent(key) !== 'environment_id') return true;
    const decoded = value ? decodeURIComponent(value) : undefined;
    // Not a real environment id (e.g. `eq.5` from a user column also named environment_id) -
    // leave this pair alone so it reaches PostgREST as the filter it actually is.
    if (decoded && !UUID_PATTERN.test(decoded)) return true;
    environmentId = decoded;
    return false;
  });

  return { url: path + (remaining.length ? '?' + remaining.join('&') : ''), environmentId };
}

function replaceUrlForPostgrest(url: string) {
  const path = '/api/tooljet-db';
  const pathRegex = new RegExp(`${maybeSetSubPath(path)}/proxy`);
  const parts = url.split('?');
  const queryString = parts[1];
  const updatedUrl = parts[0].replace(pathRegex, '');

  return updatedUrl + (queryString ? '?' + queryString : '');
}

// Same rule as environment_id: only a bare uuid is the branch scope, an operator value is a user column filter.
export function stripBranchId(url: string): string {
  const [path, queryString] = url.split('?');
  if (!queryString) return url;
  const remaining = queryString.split('&').filter((pair) => {
    const [key, value] = pair.split('=');
    return !(decodeURIComponent(key) === 'branch_id' && value && UUID_PATTERN.test(decodeURIComponent(value)));
  });
  return path + (remaining.length ? '?' + remaining.join('&') : '');
}
