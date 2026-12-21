import { App } from '@entities/app.entity';
import { Organization } from '@entities/organization.entity';
import { User } from '@entities/user.entity';
import { EntityManager } from 'typeorm';
import { AppUpdateDto } from '../dto';
import { AppEnvironment } from '@entities/app_environments.entity';
import { AppBase } from '@entities/app_base.entity';
import { UserPermissions } from '@modules/ability/types';
export interface IAppsUtilService {
  create(
    name: string,
    user: User,
    type: string,
    isInitialisedFromPrompt: boolean,
    manager: EntityManager,
    branchId?: string
  ): Promise<App>;
  findAppWithIdOrSlug(slug: string, organizationId: string): Promise<App>;
  validateVersionEnvironment(
    environmentName: string,
    environmentId: string,
    currentEnvIdOfVersion: string,
    organizationId: string
  ): Promise<AppEnvironment>;
  getAppOrganizationDetails(app: App): Promise<Organization>;
  update(app: App, appUpdateDto: AppUpdateDto, organizationId?: string, manager?: EntityManager): Promise<void>;
  all(
    user: User,
    page: number,
    searchKey: string,
    type: string,
    isGetAll: boolean,
    branchId?: string,
    context?: string,
    userPermission?: UserPermissions
  ): Promise<AppBase[]>;
  count(user: User, searchKey: string, type: string, branchId?: string): Promise<number>;
  mergeDefaultComponentData(pages: any[]): any[];
  findAppDataByCorelationIds(
    coRelationIds: string[],
    organizationId: string,
    branchId?: string,
    manager?: EntityManager
  ): Promise<Map<string, { slug: string | null; currentVersionId: string | null }>>;
  collectLinkedAppsForResponse(
    pages: any[],
    events: any[],
    organizationId: string,
    branchId?: string | (() => Promise<string | undefined>),
    manager?: EntityManager
  ): Promise<Record<string, { slug: string | null; currentVersionId: string | null }>>;
}
