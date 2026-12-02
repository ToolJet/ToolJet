import { Injectable, NotImplementedException } from '@nestjs/common';
import {
  StorageBucketCreateInput,
  StorageBucketDeleteOptions,
  StorageBucketUpdateInput,
  StorageBucketVisibilityInput,
  StorageBucketVisibilityResult,
  StorageBucketView,
  StorageObjectContent,
  StorageLinkContent,
  StorageObjectListOptions,
  StorageObjectPage,
  StorageActor,
  StorageAuditMode,
  StorageObjectPutInput,
  StorageObjectUpdateInput,
  StorageObjectView,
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

  async updateSettings(
    organizationId: string,
    input: StorageSettingsInput,
    userId?: string
  ): Promise<StorageSettingsView> {
    throw new NotImplementedException();
  }

  async listBuckets(organizationId: string, environmentId?: string): Promise<StorageBucketView[]> {
    throw new NotImplementedException();
  }

  async createBucket(
    organizationId: string,
    input: StorageBucketCreateInput,
    userId?: string
  ): Promise<StorageBucketView> {
    throw new NotImplementedException();
  }

  async updateBucket(
    organizationId: string,
    id: string,
    patch: StorageBucketUpdateInput,
    userId?: string
  ): Promise<StorageBucketView> {
    throw new NotImplementedException();
  }

  async setBucketVisibility(
    organizationId: string,
    id: string,
    input: StorageBucketVisibilityInput,
    userId?: string
  ): Promise<StorageBucketVisibilityResult> {
    throw new NotImplementedException();
  }

  async deleteBucket(
    organizationId: string,
    id: string,
    options: StorageBucketDeleteOptions,
    userId?: string
  ): Promise<void> {
    throw new NotImplementedException();
  }

  async putObject(organizationId: string, input: StorageObjectPutInput): Promise<StorageObjectView> {
    throw new NotImplementedException();
  }

  async listObjects(
    organizationId: string,
    bucketId: string,
    environmentId: string | undefined,
    options: StorageObjectListOptions
  ): Promise<StorageObjectPage> {
    throw new NotImplementedException();
  }

  async getObjectContent(organizationId: string, objectId: string): Promise<StorageObjectContent> {
    throw new NotImplementedException();
  }

  async renameObject(
    organizationId: string,
    objectId: string,
    key: string,
    userId?: string
  ): Promise<StorageObjectView> {
    throw new NotImplementedException();
  }

  async deleteObject(
    organizationId: string,
    objectId: string,
    userId?: string,
    auditMode?: StorageAuditMode
  ): Promise<void> {
    throw new NotImplementedException();
  }

  async updateObject(
    organizationId: string,
    objectId: string,
    patch: StorageObjectUpdateInput,
    actor: StorageActor
  ): Promise<StorageObjectView> {
    throw new NotImplementedException();
  }

  async setPublic(
    organizationId: string,
    objectId: string,
    isPublic: boolean,
    actor: StorageActor,
    auditMode?: StorageAuditMode
  ): Promise<StorageObjectView> {
    throw new NotImplementedException();
  }

  async getPublicContent(token: unknown, ifNoneMatch?: string): Promise<StorageLinkContent> {
    throw new NotImplementedException();
  }

  async getSignedContent(
    objectId: string,
    exp: unknown,
    sig: unknown,
    ifNoneMatch?: string
  ): Promise<StorageLinkContent> {
    throw new NotImplementedException();
  }

  async getBucketByName(organizationId: string, name: string): Promise<StorageBucketView> {
    throw new NotImplementedException();
  }

  async findObjectByKey(
    organizationId: string,
    environmentId: string,
    bucketName: string,
    key: string
  ): Promise<StorageObjectView> {
    throw new NotImplementedException();
  }
}
