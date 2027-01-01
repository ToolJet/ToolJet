import { EntityManager, DeleteResult } from 'typeorm';
import { OrganizationConstantType } from '../constants';

export type ConstantReference = { name: string; type: OrganizationConstantType };

/** `fromEnv`: defined in the server environment, so stored in plain text. */
export type ConstantValue = { value: string; fromEnv?: boolean };

export interface IOrganizationConstantsUtilService {
  encryptSecret(workspaceId: string, value: string): Promise<string>;
  decryptSecret(workspaceId: string, value: string): Promise<string>;

  createOrgConstantsInAllEnvironments(
    organizationId: string,
    orgConstantId: string,
    manager?: EntityManager
  ): Promise<void>;

  updateOrgEnvironmentConstant(
    constantValue: string,
    environmentId: string,
    orgConstantId: string,
    userId: string,
    manager?: EntityManager
  ): Promise<void>;

  getOrgEnvironmentConstants(
    references: ConstantReference[],
    organizationId: string,
    environmentId: string,
    manager?: EntityManager
  ): Promise<(ConstantValue | null)[]>;

  deleteOrgEnvironmentConstant(
    constantId: string,
    organizationId: string,
    userId: string,
    environmentId?: string
  ): Promise<DeleteResult>;
}
