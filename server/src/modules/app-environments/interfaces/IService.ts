import { AppEnvironment } from 'src/entities/app_environments.entity';
import { AppVersion } from 'src/entities/app_version.entity';
import { AppEnvironmentActionParametersDto } from '../dto';
import { IAppEnvironmentResponse } from './IAppEnvironmentResponse';
import { EntityManager } from 'typeorm';
import { EnvironmentSetupResponseDto, UpdateEnvironmentSetupDto } from '../dto/update-setup.dto';

export interface IAppEnvironmentService {
  init(editingVersionId: string, organizationId: string, user?: any): Promise<IAppEnvironmentResponse>;
  processActions(
    organizationId: string,
    action: string,
    actionParameters: AppEnvironmentActionParametersDto
  ): Promise<any>;
  get(
    organizationId: string,
    id?: string,
    priorityCheck?: boolean,
    licenseCheck?: boolean,
    manager?: EntityManager
  ): Promise<AppEnvironment>;
  create(organizationId: string, name: string, isDefault?: boolean, priority?: number): Promise<AppEnvironment>;
  update(id: string, name: string, organizationId: string): Promise<any>;
  getAll(organizationId: string, appId?: string): Promise<AppEnvironment[]>;
  getVersionsByEnvironment(organizationId: string, appId: string, currentEnvironmentId?: string): Promise<AppVersion[]>;
  delete(id: string, organizationId: string): Promise<any>;
  getVersion(id: string): Promise<AppVersion>;
  getSetup(organizationId: string, manager?: EntityManager): Promise<EnvironmentSetupResponseDto>;
  updateSetup(user: any, updateEnvironmentSetupDto: UpdateEnvironmentSetupDto): Promise<EnvironmentSetupResponseDto>;
}
