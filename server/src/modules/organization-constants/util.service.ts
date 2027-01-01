import { EncryptionService } from '@modules/encryption/service';
import { ConstantReference, ConstantValue, IOrganizationConstantsUtilService } from './interfaces/IUtilService';
import { OrganizationConstantRepository } from './repository';
import { EntityManager, DeleteResult } from 'typeorm';
import { OrgEnvironmentConstantValue } from 'src/entities/org_environment_constant_values.entity';
import { AppEnvironmentUtilService } from '@modules/app-environments/util.service';
import { dbTransactionWrap, getConnectionInstance } from '@helpers/database.helper';
import { Injectable } from '@nestjs/common';
import { OrganizationConstant } from '@entities/organization_constants.entity';
import { OrganizationConstantType, SECRET_VALUE_MASK } from './constants';
import { ConstantWithEnvironmentValues } from './types';

@Injectable()
export class OrganizationConstantsUtilService implements IOrganizationConstantsUtilService {
  constructor(
    protected readonly encryptionService: EncryptionService,
    protected readonly organizationConstantRepository: OrganizationConstantRepository,
    protected readonly appEnvironmentUtilService: AppEnvironmentUtilService
  ) {}

  async encryptSecret(workspaceId: string, value: string) {
    return await this.encryptionService.encryptColumnValue('org_environment_constant_values', workspaceId, value);
  }

  async decryptSecret(workspaceId: string, value: string) {
    if (!value) {
      return value;
    }
    return await this.encryptionService.decryptColumnValue('org_environment_constant_values', workspaceId, value);
  }

  async createOrgConstantsInAllEnvironments(
    organizationId: string,
    orgConstantId: string,
    manager?: EntityManager
  ): Promise<void> {
    await dbTransactionWrap(async (manager: EntityManager) => {
      const allEnvs = await this.appEnvironmentUtilService.getAllEnvironments(organizationId, manager);
      await Promise.all(
        allEnvs.map((env) => {
          const constantValue = manager.create(OrgEnvironmentConstantValue, {
            organizationConstantId: orgConstantId,
            environmentId: env.id,
            value: '',
            createdAt: new Date(),
            updatedAt: new Date(),
          });
          return manager.save(constantValue);
        })
      );
    }, manager);
  }

  async updateOrgEnvironmentConstant(
    constantValue: string,
    environmentId: string,
    orgConstantId: string,
    userId: string,
    manager?: EntityManager
  ): Promise<void> {
    await dbTransactionWrap(async (manager: EntityManager) => {
      await manager.update(
        OrgEnvironmentConstantValue,
        { environmentId, organizationConstantId: orgConstantId },
        { value: constantValue, updatedAt: new Date() }
      );
      await this.touchConstant(orgConstantId, userId, manager);
    }, manager);
  }

  // Values live in a child table, so a value write must stamp the parent row to show who changed it and when.
  protected async touchConstant(orgConstantId: string, userId: string, manager: EntityManager): Promise<void> {
    await manager.update(OrganizationConstant, { id: orgConstantId }, { updatedBy: userId });
  }

  /** Values in the order of `references`; null for a constant that does not exist or has no value there. */
  async getOrgEnvironmentConstants(
    references: ConstantReference[],
    organizationId: string,
    environmentId: string,
    manager?: EntityManager
  ): Promise<(ConstantValue | null)[]> {
    const envId = await this.environmentIdOrDefault(organizationId, environmentId, manager);
    return this.findEnvironmentValues(references, organizationId, envId, manager);
  }

  // Some callers send no environment, such as the OAuth callback. Data source options then come from the
  // default environment, so constants must too.
  protected async environmentIdOrDefault(
    organizationId: string,
    environmentId?: string,
    manager?: EntityManager
  ): Promise<string> {
    return environmentId || (await this.appEnvironmentUtilService.get(organizationId, null, false, manager)).id;
  }

  // One statement for all constants, and no transaction: a lookup that holds one pool connection while it asks
  // for another starves the pool.
  protected async findEnvironmentValues(
    references: ConstantReference[],
    organizationId: string,
    environmentId: string,
    manager?: EntityManager
  ): Promise<(OrgEnvironmentConstantValue | null)[]> {
    if (references.length === 0) return [];

    const constants = await (manager || getConnectionInstance().manager)
      .createQueryBuilder(OrganizationConstant, 'constant')
      .leftJoinAndSelect('constant.orgEnvironmentConstantValues', 'value', 'value.environmentId = :environmentId', {
        environmentId,
      })
      .where('constant.organizationId = :organizationId AND constant.constantName = ANY(:names)', {
        organizationId,
        names: [...new Set(references.map(({ name }) => name))],
      })
      .getMany();

    return references.map(({ name, type }) => {
      const constant = constants.find((found) => found.constantName === name && found.type === type);
      return constant?.orgEnvironmentConstantValues[0] ?? null;
    });
  }

  async deleteOrgEnvironmentConstant(
    constantId: string,
    organizationId: string,
    userId: string,
    environmentId?: string
  ): Promise<DeleteResult> {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      const constantToDelete = await this.organizationConstantRepository.findOneByIdAndOrganizationId(
        constantId,
        organizationId
      );
      if (!constantToDelete) {
        throw new Error('Constant not found');
      }

      // If no environmentId is provided, delete the constant from all environments
      if (!environmentId) {
        return this.organizationConstantRepository.deleteOneById(constantId);
      }

      if (constantToDelete.orgEnvironmentConstantValues.length === 1) {
        return this.organizationConstantRepository.deleteOneById(constantId);
      } else {
        const environmentValueToDelete = constantToDelete.orgEnvironmentConstantValues.find(
          (value) => value.environmentId === environmentId
        );
        if (!environmentValueToDelete) {
          throw new Error('Environment value not found');
        }
        await this.touchConstant(constantId, userId, manager);
        return manager.update(
          OrgEnvironmentConstantValue,
          { id: environmentValueToDelete.id },
          { value: '', updatedAt: new Date() }
        );
      }
    });
  }

  // Returns copies: callers may pass objects owned by the .env constants cache.
  removeSecretValues(constants: ConstantWithEnvironmentValues[]): ConstantWithEnvironmentValues[] {
    return constants.map((constant) =>
      constant.type === OrganizationConstantType.SECRET
        ? { ...constant, values: constant.values.map((value) => ({ ...value, value: SECRET_VALUE_MASK })) }
        : constant
    );
  }
}
