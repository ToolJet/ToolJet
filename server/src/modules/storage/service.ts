import { Injectable, NotImplementedException } from '@nestjs/common';
import {
  StorageActor,
  StorageConnectionInput,
  StorageConnectionTestResult,
  StorageConnectionView,
  StorageFileContent,
  StorageFilePage,
  StorageFilePutInput,
  StorageFileUpdateInput,
  StorageFileView,
  StorageLinkContent,
  StorageListOptions,
  StorageSelection,
  StorageSettingsInput,
  StorageSettingsView,
} from './types';

/*
  CE stub. Storage is an enterprise feature; the implementation lives in ee/storage/. Every method answers 501 so the
  routes exist on CE with a defined response.
*/
@Injectable()
export class StorageService {
  async resolveEnvironment(organizationId: string, environmentId?: string): Promise<string> {
    throw new NotImplementedException();
  }

  async getSettings(organizationId: string): Promise<StorageSettingsView> {
    throw new NotImplementedException();
  }

  async updateSettings(organizationId: string, input: StorageSettingsInput): Promise<StorageSettingsView> {
    throw new NotImplementedException();
  }

  async getConnection(organizationId: string): Promise<StorageConnectionView> {
    throw new NotImplementedException();
  }

  async saveConnection(organizationId: string, input: StorageConnectionInput): Promise<StorageConnectionView> {
    throw new NotImplementedException();
  }

  async deleteConnection(organizationId: string): Promise<void> {
    throw new NotImplementedException();
  }

  async testConnection(organizationId: string): Promise<StorageConnectionTestResult[]> {
    throw new NotImplementedException();
  }

  async listFiles(
    organizationId: string,
    environmentId: string | undefined,
    options: StorageListOptions
  ): Promise<StorageFilePage> {
    throw new NotImplementedException();
  }

  async putFile(organizationId: string, input: StorageFilePutInput): Promise<StorageFileView> {
    throw new NotImplementedException();
  }

  async createFolder(
    organizationId: string,
    environmentId: string | undefined,
    prefix: string
  ): Promise<{ prefix: string }> {
    throw new NotImplementedException();
  }

  async getFileContent(
    organizationId: string,
    environmentId: string | undefined,
    key: string
  ): Promise<StorageFileContent> {
    throw new NotImplementedException();
  }

  async findFile(
    organizationId: string,
    environmentId: string | undefined,
    key: string
  ): Promise<StorageFileView & { environmentId: string }> {
    throw new NotImplementedException();
  }

  async updateFile(
    organizationId: string,
    environmentId: string | undefined,
    input: StorageFileUpdateInput,
    actor: StorageActor
  ): Promise<StorageFileView> {
    throw new NotImplementedException();
  }

  async deleteFiles(
    organizationId: string,
    environmentId: string | undefined,
    selection: StorageSelection
  ): Promise<{ deleted: number }> {
    throw new NotImplementedException();
  }

  async setFilesPublic(
    organizationId: string,
    environmentId: string | undefined,
    selection: StorageSelection,
    isPublic: boolean
  ): Promise<{ updated: number }> {
    throw new NotImplementedException();
  }

  linkFor(file: StorageFileView & { environmentId: string }): { url: string; expiresAt?: string } {
    throw new NotImplementedException();
  }

  async getPublicContent(token: unknown, ifNoneMatch?: string): Promise<StorageLinkContent> {
    throw new NotImplementedException();
  }

  async getSignedContent(
    environmentId: string,
    encodedKey: string,
    exp: unknown,
    sig: unknown,
    ifNoneMatch?: string
  ): Promise<StorageLinkContent> {
    throw new NotImplementedException();
  }
}
