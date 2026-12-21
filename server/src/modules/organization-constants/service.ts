import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DeleteResult, EntityManager } from 'typeorm';
import { CreateOrganizationConstantDto, UpdateOrganizationConstantDto } from '@modules/organization-constants/dto';
import { dbTransactionWrap } from '@helpers/database.helper';
import { OrganizationConstant } from '@entities/organization_constants.entity';
import { AppEnvironmentUtilService } from '@modules/app-environments/util.service';
import { IOrganizationConstantsService } from './interfaces/IService';
import { OrganizationConstantsUtilService } from './util.service';
import { OrganizationConstantType } from './constants';
import { OrganizationConstantRepository } from './repository';
import { isUUID } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { AppEnvironment } from '@entities/app_environments.entity';
import { Organization } from '@entities/organization.entity';
import { LICENSE_FIELD } from '@modules/licensing/constants';
import { LicenseTermsService } from '@modules/licensing/interfaces/IService';
import {
  CONSTANT_TYPES_V2,
  ConstantV2ResponseDto,
  ConstantValueV2Dto,
  CreateConstantV2Dto,
  ListConstantsV2QueryDto,
  ListConstantsV2ResponseDto,
  MASKED_SECRET_V2,
  UpdateConstantV2Dto,
} from './dto/v2';
import { EnvironmentConstantsService } from './services/environment-constants.service';
import { OrganizationConstantV2 } from './types/v2';
import { planConstantValuesV2 } from './helpers/v2-values';
const secretValue = '**********';
const ALREADY_EXISTS = {
  message: 'A constant of this type with this name already exists in the workspace.',
  code: 'CONSTANT_ALREADY_EXISTS',
};
const READ_ONLY = {
  message: 'This constant comes from an environment variable and cannot be changed through the API.',
  code: 'CONSTANT_READ_ONLY',
};
const MULTI_ENVIRONMENT_NOT_ENABLED = {
  message: 'Distinct values per environment need multi-environment, which your plan does not include.',
  code: 'MULTI_ENVIRONMENT_NOT_ENABLED',
};

/** A constant from TOOLJET_{GLOBAL|SECRET}_CONSTANTS__*, as the environment constants service parses it. */
interface EnvironmentConstant {
  id: string;
  name: string;
  type: OrganizationConstantType;
  values: { id: string; environmentName: string; value: string }[];
}

interface ConstantRow {
  name: string;
  type: OrganizationConstantType;
  managed?: OrganizationConstant;
  fromEnv?: EnvironmentConstant;
}

const isV2Type = (type: string): type is OrganizationConstantType =>
  (CONSTANT_TYPES_V2 as readonly string[]).includes(type);

@Injectable()
export class OrganizationConstantsService implements IOrganizationConstantsService {
  constructor(
    protected readonly organizationConstantRepository: OrganizationConstantRepository,
    protected readonly organizationConstantsUtilService: OrganizationConstantsUtilService,
    protected readonly appEnvironmentUtilService: AppEnvironmentUtilService,
    protected readonly environmentConstantsService: EnvironmentConstantsService,
    protected readonly licenseTermsService: LicenseTermsService
  ) {}

  async allEnvironmentConstants(
    organizationId: string,
    decryptSecretValue?: boolean,
    type?: OrganizationConstantType
  ): Promise<OrganizationConstant[]> {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      const result = await this.organizationConstantRepository.findAllByOrganizationId(organizationId, type);
      const appEnvironments = await this.appEnvironmentUtilService.getAll(organizationId);

      const constantsWithValues = await Promise.all(
        result.map(async (constant) => {
          // Skip processing values if type is SECRET and decryptSecretValue is false
          if (constant.type === OrganizationConstantType.SECRET && !decryptSecretValue) {
            return {
              name: constant.constantName,
            };
          }

          const values = await Promise.all(
            appEnvironments.map(async (env) => {
              let resolvedValue = '';

              const value = constant.orgEnvironmentConstantValues.find((value) => value.environmentId === env.id);
              if (value) {
                if (constant.type === OrganizationConstantType.SECRET) {
                  resolvedValue = decryptSecretValue
                    ? await this.organizationConstantsUtilService.decryptSecret(organizationId, value.value)
                    : secretValue;
                } else {
                  resolvedValue = await this.organizationConstantsUtilService.decryptSecret(
                    organizationId,
                    value.value
                  );
                }
              }

              return {
                environmentName: env.name,
                value: resolvedValue,
              };
            })
          );

          return {
            id: constant.id,
            name: constant.constantName,
            values,
            createdAt: constant.createdAt,
            type: constant.type,
          };
        })
      );

      return constantsWithValues.filter(Boolean);
    });
  }

  async getConstantsForEnvironment(
    organizationId: string,
    environmentId: string,
    type?: OrganizationConstantType
  ): Promise<any[]> {
    return dbTransactionWrap(async (manager: EntityManager) => {
      const result = await this.organizationConstantRepository.findByEnvironment(organizationId, environmentId, type);

      return await Promise.all(
        result.map(async (constant) => {
          const resolvedValue = !(constant.type === OrganizationConstantType.SECRET)
            ? await this.organizationConstantsUtilService.decryptSecret(
                organizationId,
                constant.orgEnvironmentConstantValues[0].value
              )
            : secretValue;

          return {
            id: constant.id,
            name: constant.constantName,
            type: constant.type,
            value: resolvedValue,
          };
        })
      );
    });
  }

  async create(
    organizationConstant: CreateOrganizationConstantDto,
    organizationId: string,
    isMultiEnvEnabled?: boolean,
    manager?: EntityManager
  ): Promise<OrganizationConstant | []> {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      const newOrganizationConstant = this.organizationConstantRepository.create({
        constantName: organizationConstant.constant_name,
        organizationId,
        type: organizationConstant.type,
      });

      const savedOrganizationConstant = await manager.save(OrganizationConstant, newOrganizationConstant);

      // Creating empty options mapping for the constant
      await this.organizationConstantsUtilService.createOrgConstantsInAllEnvironments(
        organizationId,
        savedOrganizationConstant.id,
        manager
      );

      let environmentsToUpdate = [];
      if (isMultiEnvEnabled) {
        const environmentsIds = organizationConstant.environments;
        environmentsToUpdate = environmentsIds.map(async (environmentId) => {
          return await this.appEnvironmentUtilService.get(organizationId, environmentId, false);
        });
      } else {
        /* 
          Basic plan customer. lets update all environment constant values. 
          this will help us to run the apps successfully when the user buys enterprise plan 
        */
        environmentsToUpdate = await this.appEnvironmentUtilService.getAll(organizationId);
      }

      await Promise.all(
        environmentsToUpdate.map(async (environment) => {
          const encryptedValue = await this.organizationConstantsUtilService.encryptSecret(
            organizationId,
            organizationConstant.value
          );
          await this.organizationConstantsUtilService.updateOrgEnvironmentConstant(
            encryptedValue,
            (await environment).id,
            savedOrganizationConstant.id,
            manager
          );
        })
      );

      return savedOrganizationConstant;
    }, manager);
  }

  async update(
    constantId: string,
    organizationId: string,
    params: UpdateOrganizationConstantDto,
    isMultiEnvironmentEnabled = false,
    manager?: EntityManager
  ): Promise<OrganizationConstant> {
    const { constant_name, environment_id, value } = params;

    if (!constant_name && !value) {
      throw new Error('Nothing to update');
    }

    return await dbTransactionWrap(async (manager: EntityManager) => {
      const constantToUpdate = await manager.findOne(OrganizationConstant, {
        where: { id: constantId, organizationId },
      });

      if (!constantToUpdate) {
        throw new Error('Constant not found');
      }

      if (constant_name) {
        constantToUpdate.constantName = constant_name;
      }

      await manager.save(constantToUpdate);
      let environmentsToUpdate = [];
      if (!isMultiEnvironmentEnabled) {
        environmentsToUpdate = await this.appEnvironmentUtilService.getAll(organizationId);
      } else {
        const environment = await this.appEnvironmentUtilService.get(organizationId, environment_id, false);
        environmentsToUpdate.push(environment);
      }

      if (value) {
        await Promise.all(
          environmentsToUpdate.map(async (environment) => {
            const encryptedValue = await this.organizationConstantsUtilService.encryptSecret(organizationId, value);
            await this.organizationConstantsUtilService.updateOrgEnvironmentConstant(
              encryptedValue,
              environment.id,
              constantToUpdate.id,
              manager
            );
          })
        );
      }

      return constantToUpdate;
    }, manager);
  }

  async delete(constantId: string, organizationId: string, environmentId?: string): Promise<DeleteResult> {
    return await this.organizationConstantsUtilService.deleteOrgEnvironmentConstant(
      constantId,
      organizationId,
      environmentId
    );
  }

  // External API v2 (`/api/v2/ext/workspaces/:w/constants`). Writes go through create/update and the util delete.

  /** The constant a route names: a managed one by id, else one from an environment variable (ids are per process). */
  async findConstantV2(identifier: string, organizationId: string): Promise<OrganizationConstantV2> {
    const managed = isUUID(identifier)
      ? await this.organizationConstantRepository.findOne({ where: { id: identifier, organizationId } })
      : null;
    if (managed && isV2Type(managed.type)) {
      return { id: managed.id, name: managed.constantName, type: managed.type, source: 'managed', organizationId };
    }
    const fromEnv = (await this.environmentConstantsV2(organizationId)).find(({ id }) => id === identifier);
    if (fromEnv) return { id: fromEnv.id, name: fromEnv.name, type: fromEnv.type, source: 'env', organizationId };
    throw new NotFoundException('Constant not found');
  }

  async getConstantV2(constant: OrganizationConstantV2): Promise<ConstantV2ResponseDto> {
    const environments = await this.organizationConstantRepository.findWorkspaceEnvironmentsV2(constant.organizationId);
    if (constant.source === 'env') {
      const fromEnv = (await this.environmentConstantsV2(constant.organizationId)).find(({ id }) => id === constant.id);
      return this.toEnvironmentConstantV2(fromEnv, environments);
    }
    const managed = await this.organizationConstantRepository.findOneByIdAndOrganizationId(
      constant.id,
      constant.organizationId
    );
    return this.toManagedConstantV2(managed, environments);
  }

  async listConstantsV2(workspace: Organization, query: ListConstantsV2QueryDto): Promise<ListConstantsV2ResponseDto> {
    const page = query.page ?? 1;
    const perPage = query.per_page ?? 20;
    const environments = await this.organizationConstantRepository.findWorkspaceEnvironmentsV2(workspace.id);
    if (query.environment_id && !environments.some(({ id }) => id === query.environment_id)) {
      throw new UnprocessableEntityException('environment_id is not an environment of this workspace');
    }
    const search = query.search?.toLowerCase();
    const matches = (name: string, type: OrganizationConstantType) =>
      (!search || name.toLowerCase().includes(search)) && (!query.type || type === query.type);

    const managed =
      query.source === 'env' ? [] : await this.organizationConstantRepository.findManagedConstantsV2(workspace.id);
    const fromEnv = query.source === 'managed' ? [] : await this.environmentConstantsV2(workspace.id);
    const rows: ConstantRow[] = [
      ...managed
        .filter(({ constantName, type }) => matches(constantName, type))
        .map((constant): ConstantRow => ({ name: constant.constantName, type: constant.type, managed: constant })),
      ...fromEnv
        .filter(({ name, type }) => matches(name, type))
        .map((constant): ConstantRow => ({ name: constant.name, type: constant.type, fromEnv: constant })),
    ];
    // By name and type; a constant from an environment variable before the managed one it overrides.
    rows.sort((a, b) => a.name.localeCompare(b.name) || a.type.localeCompare(b.type) || (a.managed ? 1 : -1));

    const shown = query.environment_id ? environments.filter(({ id }) => id === query.environment_id) : environments;
    const data = await Promise.all(
      rows
        .slice((page - 1) * perPage, page * perPage)
        .map((row) =>
          row.managed ? this.toManagedConstantV2(row.managed, shown) : this.toEnvironmentConstantV2(row.fromEnv, shown)
        )
    );
    return plainToInstance(ListConstantsV2ResponseDto, {
      data,
      pagination: { page, per_page: perPage, total_count: rows.length },
    });
  }

  async createConstantV2(workspace: Organization, dto: CreateConstantV2Dto): Promise<ConstantV2ResponseDto> {
    const { writes, multiEnvironment } = await this.planConstantValuesV2(workspace.id, dto.values);
    if (
      await this.organizationConstantRepository.findOneByNameOrganizationIdAndType(dto.name, workspace.id, dto.type)
    ) {
      throw new ConflictException(ALREADY_EXISTS);
    }
    const id = await dbTransactionWrap(async (manager: EntityManager) => {
      const [first, ...rest] = writes;
      const created = (await this.create(
        { constant_name: dto.name, type: dto.type, value: first.value, environments: first.environmentIds },
        workspace.id,
        multiEnvironment,
        manager
      )) as OrganizationConstant;
      for (const write of rest)
        await this.writeConstantValueV2(created.id, workspace.id, write, multiEnvironment, manager);
      return created.id;
    });
    return this.getConstantV2({
      id,
      name: dto.name,
      type: dto.type,
      source: 'managed',
      organizationId: workspace.id,
    });
  }

  async updateConstantV2(
    workspace: Organization,
    constant: OrganizationConstantV2,
    dto: UpdateConstantV2Dto
  ): Promise<ConstantV2ResponseDto> {
    if (dto.source !== undefined) throw new BadRequestException('source is set by the server and cannot be changed');
    if (dto.type !== undefined) {
      throw new UnprocessableEntityException({
        message: 'type cannot be changed; delete the constant and create it again',
        code: 'CONSTANT_TYPE_IMMUTABLE',
      });
    }
    if (dto.name === undefined && !dto.values?.length) {
      throw new BadRequestException({ message: 'Provide name or values to update', code: 'NOTHING_TO_UPDATE' });
    }
    if (constant.source === 'env') throw new ForbiddenException(READ_ONLY);

    const { writes, multiEnvironment } = dto.values?.length
      ? await this.planConstantValuesV2(workspace.id, dto.values)
      : { writes: [], multiEnvironment: false };
    const rename = dto.name !== undefined && dto.name !== constant.name ? dto.name : undefined;
    if (
      rename &&
      (await this.organizationConstantRepository.findOneByNameOrganizationIdAndType(
        rename,
        workspace.id,
        constant.type
      ))
    ) {
      throw new ConflictException(ALREADY_EXISTS);
    }

    await dbTransactionWrap(async (manager: EntityManager) => {
      if (rename) {
        await this.update(constant.id, workspace.id, { constant_name: rename }, multiEnvironment, manager);
      }
      for (const write of writes)
        await this.writeConstantValueV2(constant.id, workspace.id, write, multiEnvironment, manager);
    });
    return this.getConstantV2({ ...constant, name: rename ?? constant.name });
  }

  async deleteConstantV2(workspace: Organization, constant: OrganizationConstantV2): Promise<void> {
    if (constant.source === 'env') throw new ForbiddenException(READ_ONLY);
    await dbTransactionWrap(async (manager: EntityManager) => {
      // The dashboard clears one environment at a time and drops the row with the last value; clearing every
      // environment in turn deletes the whole constant.
      for (const environment of await this.organizationConstantRepository.findWorkspaceEnvironmentsV2(
        workspace.id,
        manager
      )) {
        const exists = await manager.exists(OrganizationConstant, { where: { id: constant.id } });
        if (!exists) break;
        await this.organizationConstantsUtilService.deleteOrgEnvironmentConstant(
          constant.id,
          workspace.id,
          environment.id,
          manager
        );
      }
    });
  }

  // One dashboard update per environment; without multi-environment the dashboard writes every environment anyway.
  private async writeConstantValueV2(
    constantId: string,
    organizationId: string,
    write: { value: string; environmentIds: string[] },
    multiEnvironment: boolean,
    manager: EntityManager
  ): Promise<void> {
    const environmentIds = multiEnvironment ? write.environmentIds : [undefined];
    for (const environmentId of environmentIds) {
      await this.update(
        constantId,
        organizationId,
        { value: write.value, environment_id: environmentId },
        multiEnvironment,
        manager
      );
    }
  }

  private async planConstantValuesV2(organizationId: string, values: ConstantValueV2Dto[]) {
    const multiEnvironment = !!(await this.licenseTermsService.getLicenseTerms(
      LICENSE_FIELD.MULTI_ENVIRONMENT,
      organizationId
    ));
    if (!multiEnvironment && values.length > 1) throw new ForbiddenException(MULTI_ENVIRONMENT_NOT_ENABLED);
    const environments = await this.organizationConstantRepository.findWorkspaceEnvironmentsV2(organizationId);
    return {
      writes: planConstantValuesV2(
        values,
        environments.map(({ id }) => id)
      ),
      multiEnvironment,
    };
  }

  private async toManagedConstantV2(
    constant: OrganizationConstant,
    environments: AppEnvironment[]
  ): Promise<ConstantV2ResponseDto> {
    const values = await Promise.all(
      environments.map(async (environment) => {
        const stored = constant.orgEnvironmentConstantValues?.find(
          ({ environmentId }) => environmentId === environment.id
        );
        const value =
          constant.type === OrganizationConstantType.SECRET
            ? MASKED_SECRET_V2
            : ((await this.organizationConstantsUtilService.decryptSecret(constant.organizationId, stored?.value)) ??
              '');
        return { environment_id: environment.id, environment_name: environment.name, value };
      })
    );
    return plainToInstance(ConstantV2ResponseDto, {
      id: constant.id,
      name: constant.constantName,
      type: constant.type,
      values,
      source: 'managed',
    });
  }

  private toEnvironmentConstantV2(
    constant: EnvironmentConstant,
    environments: AppEnvironment[]
  ): ConstantV2ResponseDto {
    const values = environments.map((environment) => ({
      environment_id: environment.id,
      environment_name: environment.name,
      value:
        constant.type === OrganizationConstantType.SECRET
          ? MASKED_SECRET_V2
          : String(constant.values.find(({ id }) => id === environment.id)?.value ?? ''),
    }));
    return plainToInstance(ConstantV2ResponseDto, {
      id: constant.id,
      name: constant.name,
      type: constant.type,
      values,
      source: 'env',
    });
  }

  // A copy: the service caches its parse per workspace and other callers mask that cache in place.
  private async environmentConstantsV2(organizationId: string): Promise<EnvironmentConstant[]> {
    const parsed: EnvironmentConstant[] = (await this.environmentConstantsService.getConstants(organizationId)) ?? [];
    return JSON.parse(JSON.stringify(parsed)).filter(({ type }: EnvironmentConstant) => isV2Type(type));
  }
}
