import { EntityManager } from 'typeorm';
import { AppEnvironment } from 'src/entities/app_environments.entity';
import { DataSourceVersionOptions } from '@entities/data_source_version_options.entity';
import { IAppEnvironmentResponse } from './IAppEnvironmentResponse';
import { AppVersion } from '@entities/app_version.entity';

export interface EffectiveEnvironment {
  id: string;
  name: string;
  priority: number;
  isDefault: boolean;
  enabled: boolean;
}

export interface EffectiveEnvironmentSetup {
  envs: EffectiveEnvironment[];
  editingEnabled: boolean;
  editableEnvId: string | null;
  licensed: boolean;
}

export interface IAppEnvironmentUtilService {
  getByPriority(organizationId: string, ASC?: boolean, manager?: EntityManager): Promise<AppEnvironment>;
  updateOptions(options: object, environmentId: string, dataSourceId: string, manager?: EntityManager): Promise<void>;
  getEnvironmentByName(name: string, organizationId: string, manager?: EntityManager): Promise<AppEnvironment>;
  getAllEnvironments(organizationId: string, manager?: EntityManager): Promise<AppEnvironment[]>;
  calculateButtonVisibility(
    isMultiEnvironmentEnabled: boolean,
    appVersionEnvironment?: AppEnvironment,
    appId?: string,
    versionId?: string,
    manager?: EntityManager
  ): Promise<{ shouldRenderPromoteButton: boolean; shouldRenderReleaseButton: boolean }>;
  assertOwnedByOrganization(
    organizationId: string,
    ids: { appId?: string; environmentId?: string },
    manager: EntityManager
  ): Promise<void>;
  getSelectedVersion(selectedEnvironmentId: string, appId: string, manager?: EntityManager): Promise<any>;
  resolveEnvironmentId(
    organizationId: string,
    requestedEnvironmentId?: string,
    manager?: EntityManager,
    forRead?: boolean
  ): Promise<string>;
  get(
    organizationId: string,
    id?: string,
    priorityCheck?: boolean,
    manager?: EntityManager,
    licenseCheck?: boolean
  ): Promise<AppEnvironment>;
  getAll(organizationId: string, appId?: string, manager?: EntityManager): Promise<AppEnvironment[]>;
  getEffectiveSetup(organizationId: string, manager?: EntityManager): Promise<EffectiveEnvironmentSetup>;
  isEnabled(organizationId: string, environmentId: string, manager?: EntityManager): Promise<boolean>;
  canEdit(organizationId: string, environmentId: string, manager?: EntityManager): Promise<boolean>;
  getEditableEnv(organizationId: string, manager?: EntityManager): Promise<AppEnvironment | null>;
  getFirstEnabledEnv(organizationId: string, manager?: EntityManager): Promise<AppEnvironment | null>;
  getNextEnabledEnv(
    organizationId: string,
    environmentId: string,
    manager?: EntityManager
  ): Promise<AppEnvironment | null>;
  canRelease(organizationId: string, manager?: EntityManager): Promise<boolean>;
  getOptions(
    dataSourceId: string,
    organizationId: string,
    environmentId?: string,
    branchId?: string
  ): Promise<DataSourceVersionOptions>;
  init(
    editorVersion: Partial<AppVersion>,
    organizationId: string,
    isMultiEnvironmentEnabled: boolean,
    manager?: EntityManager
  ): Promise<IAppEnvironmentResponse>;
}
