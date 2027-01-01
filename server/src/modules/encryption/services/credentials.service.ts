import { dbTransactionWrap, getConnectionInstance } from '@helpers/database.helper';
import { Injectable } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import { EncryptionService } from '../service';
import { Credential } from '@entities/credential.entity';

/**
 * ███████████████████████████████████████████████████████████████████████████████
 * █                                                                             █
 * █                               DEPRECATED                                    █
 * █                                                                             █
 * █  For data-source OAuth tokens, this table/service is deprecated.            █
 * █  Use datasource_user_token_data (see data_source_user_token.entity.ts)      █
 * █  instead. Other encrypted fields (passwords, API keys, workspace           █
 * █  constants) still use this service.                                        █
 * █                                                                             █
 * ███████████████████████████████████████████████████████████████████████████████
 */

@Injectable()
export class CredentialsService {
  constructor(protected readonly encryptionService: EncryptionService) {}

  /**
   * IMPORTANT: Do not modify this function signature - it is used in data migrations.
   *
   * Used in migrations:
   * - 1752749046662-EncrpyGoogleCalendarClientSecret.ts
   * - 1681463532466-addMultipleEnvForCEcreatedApps.ts (via filterEncryptedFromOptions helper)
   *
   * This function internally calls:
   * - EncryptionService.encryptColumnValue()
   */
  async create(value: string, manager?: EntityManager): Promise<Credential> {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      const newCredential = manager.create(Credential, {
        valueCiphertext: await this.encryptionService.encryptColumnValue('credentials', 'value', value),
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const credential = await manager.save(newCredential);
      return credential;
    }, manager);
  }

  async update(id: string, value: string, manager?: EntityManager) {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      const valueCiphertext = await this.encryptionService.encryptColumnValue('credentials', 'value', value);
      const params = { valueCiphertext, updatedAt: new Date() };

      return await manager.update(Credential, id, params);
    }, manager);
  }

  async getValue(credentialId: string, manager?: EntityManager): Promise<string> {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      const credential = await manager.findOne(Credential, { where: { id: credentialId } });
      const decryptedValue = await this.encryptionService.decryptColumnValue(
        'credentials',
        'value',
        credential.valueCiphertext
      );
      return decryptedValue;
    }, manager);
  }

  /** Decrypted values by credential id, read with one statement. Throws when a credential does not exist. */
  async getValues(credentialIds: string[]): Promise<Map<string, string>> {
    const ids = [...new Set(credentialIds)];
    const credentials = await getConnectionInstance().manager.findBy(Credential, { id: In(ids) });
    if (credentials.length !== ids.length) throw new Error('Credential not found');

    const values = new Map<string, string>();
    for (const { id, valueCiphertext } of credentials) {
      values.set(id, await this.encryptionService.decryptColumnValue('credentials', 'value', valueCiphertext));
    }
    return values;
  }
}
