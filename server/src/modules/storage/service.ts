import { Injectable, NotImplementedException } from '@nestjs/common';
import {
  StorageBucketCreateInput,
  StorageBucketDeleteOptions,
  StorageBucketUpdateInput,
  StorageBucketView,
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

  async deleteBucket(
    organizationId: string,
    id: string,
    options: StorageBucketDeleteOptions,
    userId?: string
  ): Promise<void> {
    throw new NotImplementedException();
  }
}
