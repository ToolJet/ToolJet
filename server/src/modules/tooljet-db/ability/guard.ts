import { AbilityGuard } from '@modules/app/guards/ability.guard';
import { ExecutionContext, Injectable } from '@nestjs/common';
import { FeatureAbilityFactory, needsTableEdit } from '.';
import { InternalTable } from '@entities/internal_table.entity';
import { ResourceDetails } from '@modules/app/types';
import { MODULES } from '@modules/app/constants/modules';
import { FEATURE_KEY } from '../constants';
import { proxiedTableRef } from '../helpers/postgrest-url-refs';

@Injectable()
export class FeatureAbilityGuard extends AbilityGuard {
  protected getAbilityFactory() {
    return FeatureAbilityFactory;
  }

  protected getSubjectType() {
    return InternalTable;
  }

  protected getResource(request): ResourceDetails[] {
    return request?.tj_needs_table_edit ? [{ resourceType: MODULES.TOOLJET_DATABASE }] : [];
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const features = this.getFeatures(context);
    request.tj_needs_table_edit = needsTableEdit(features, request.method);
    request.tj_resource_id = request.tj_needs_table_edit ? await this.resolveTableId(request, features) : undefined;
    return super.canActivate(context);
  }

  private getFeatures(context: ExecutionContext): string[] {
    const features = this.reflector.get<string | string[]>('tjFeatureId', context.getHandler());
    return Array.isArray(features) ? features : features ? [features] : [];
  }

  // Logical id (internal_tables.id), never a relation id.
  private async resolveTableId(request, features: string[]): Promise<string | undefined> {
    const { params = {}, body } = request;
    if (features.includes(FEATURE_KEY.PROXY_POSTGREST)) {
      // request.url, not originalUrl: the proxy forwards request.url.
      const ref = proxiedTableRef(request.url);
      if (!ref) return undefined;
      return 'id' in ref ? ref.id : this.findTableId(request.headers['tj-workspace-id'], ref.name);
    }
    if (params.tableId) return params.tableId;

    // Rename acts on the table named in the body; the path segment is not read.
    const tableName = features.includes(FEATURE_KEY.RENAME_TABLE) ? body?.table_name : params.tableName;
    return this.findTableId(params.organizationId, tableName);
  }

  private async findTableId(organizationId: string | undefined, tableName: string | undefined) {
    if (!tableName || !organizationId) return undefined;
    const table = await this.dataSource.manager.findOne(InternalTable, {
      where: { organizationId, tableName },
      select: ['id'],
    });
    return table?.id;
  }
}
