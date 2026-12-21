import { Repository, DataSource, EntityManager, In } from 'typeorm';
import { AppEnvironment } from '@entities/app_environments.entity';
import { OrganizationConstant } from '@entities/organization_constants.entity';
import { Injectable } from '@nestjs/common';
import { OrganizationConstantType } from './constants';

@Injectable()
export class OrganizationConstantRepository extends Repository<OrganizationConstant> {
  constructor(private readonly dataSource: DataSource) {
    super(OrganizationConstant, dataSource.createEntityManager());
  }

  // Updated function to find all organization constants by organizationId
  async findAllByOrganizationId(organizationId: string, type?: OrganizationConstantType) {
    const whereCondition: any = {
      organizationId,
    };
    // Add type filter if provided
    if (type) {
      whereCondition.type = type;
    }
    return this.find({
      where: whereCondition,
      relations: ['orgEnvironmentConstantValues'],
    });
  }

  async findOneByIdAndOrganizationId(constantId: string, organizationId: string) {
    return this.findOne({
      where: { id: constantId, organizationId },
      relations: ['orgEnvironmentConstantValues'],
    });
  }

  async findOneByNameAndOrganizationId(constantName: string, organizationId: string) {
    return this.findOne({
      where: { constantName, organizationId },
      relations: ['orgEnvironmentConstantValues'],
    });
  }

  async findByEnvironment(organizationId: string, environmentId: string, type?: OrganizationConstantType) {
    const whereCondition: any = {
      organizationId,
      orgEnvironmentConstantValues: {
        environmentId,
      },
    };

    // Add type filter if provided
    if (type) {
      whereCondition.type = type;
    }

    return this.find({
      where: whereCondition,
      relations: ['orgEnvironmentConstantValues'],
    });
  }

  async findOneByNameOrganizationIdAndType(
    constantName: string,
    organizationId: string,
    type: OrganizationConstantType
  ) {
    return this.findOne({
      where: { constantName, organizationId, type },
      relations: ['orgEnvironmentConstantValues'],
    });
  }

  // External API v2: every environment of the workspace, lowest priority first.
  findWorkspaceEnvironmentsV2(organizationId: string, manager?: EntityManager): Promise<AppEnvironment[]> {
    return (manager ?? this.manager).find(AppEnvironment, { where: { organizationId }, order: { priority: 'ASC' } });
  }

  findManagedConstantsV2(organizationId: string, manager?: EntityManager): Promise<OrganizationConstant[]> {
    return (manager ?? this.manager).find(OrganizationConstant, {
      where: { organizationId, type: In([OrganizationConstantType.GLOBAL, OrganizationConstantType.SECRET]) },
      relations: ['orgEnvironmentConstantValues'],
    });
  }

  async deleteOneById(constantId: string) {
    return this.delete({ id: constantId });
  }
}
