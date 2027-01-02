import { Injectable, NotFoundException, NotImplementedException } from '@nestjs/common';
import { User } from '@entities/user.entity';
import {
  IWorkspaceBranchService,
  WorkspaceBranchListResponse,
  CheckUpdatesResponse,
  PullWorkspaceOptions,
  PullWorkspaceResponse,
  BranchReviewStatusResponse,
  BranchUncommittedStatus,
} from './interfaces/IService';
import { CreateBranchDto, WorkspacePushDto, PullConflictResolutionDto } from './dto';

@Injectable()
export class WorkspaceBranchService implements IWorkspaceBranchService {
  async list(organizationId: string, userId?: string): Promise<WorkspaceBranchListResponse> {
    throw new NotFoundException();
  }

  async createBranch(
    organizationId: string,
    dto: CreateBranchDto,
    user?: User
  ): Promise<{ enqueued: boolean; isImport: boolean }> {
    throw new NotFoundException();
  }

  async switchBranch(
    organizationId: string,
    branchId: string,
    appId?: string,
    userId?: string
  ): Promise<{ success: boolean; resolvedAppId?: string }> {
    throw new NotFoundException();
  }

  async deleteWorkspaceBranch(organizationId: string, branchId: string, user?: User): Promise<{ enqueued: boolean }> {
    throw new NotFoundException();
  }

  async pushWorkspace(organizationId: string, dto: WorkspacePushDto, user?: User): Promise<{ success: boolean }> {
    throw new NotFoundException();
  }

  async pullWorkspace(
    organizationId: string,
    user?: User,
    sourceBranch?: string,
    branchId?: string,
    options?: PullWorkspaceOptions
  ): Promise<PullWorkspaceResponse> {
    throw new NotFoundException();
  }

  async resolveConflicts(
    organizationId: string,
    resolutions: PullConflictResolutionDto[],
    branchId?: string
  ): Promise<{ success: boolean }> {
    throw new NotFoundException();
  }

  async pullModule(
    organizationId: string,
    user: User,
    moduleId: string,
    branchId?: string,
    tagSha?: string,
    tagName?: string,
    tagDescription?: string
  ): Promise<{ success: boolean; draftVersionId: string | null }> {
    throw new NotFoundException();
  }

  async pullApp(
    organizationId: string,
    user: User,
    appId: string,
    branchId?: string,
    tagSha?: string,
    tagName?: string,
    tagDescription?: string
  ): Promise<{ success: boolean; draftVersionId: string | null }> {
    throw new NotFoundException();
  }

  async ensureAppDraft(
    organizationId: string,
    appId: string,
    branchId: string | undefined,
    user: User,
    tagSha?: string,
    tagName?: string
  ): Promise<{ draftVersionId: string | null }> {
    throw new NotFoundException();
  }

  async checkForUpdates(organizationId: string, branch?: string): Promise<CheckUpdatesResponse> {
    throw new NotFoundException();
  }

  async listRemoteBranches(organizationId: string): Promise<{ branches: any[] }> {
    throw new NotFoundException();
  }

  async getPullRequests(organizationId: string): Promise<any> {
    throw new NotFoundException();
  }

  async getBranchReviewStatus(organizationId: string, branchId: string): Promise<BranchReviewStatusResponse> {
    throw new NotFoundException();
  }

  async retryReviewStatus(organizationId: string, branchId: string): Promise<void> {
    throw new NotImplementedException();
  }

  async getEntityTags(organizationId: string, coRelationId: string): Promise<any[]> {
    throw new NotFoundException();
  }

  async getUncommittedStatus(organizationId: string, branchId: string): Promise<BranchUncommittedStatus> {
    throw new NotFoundException();
  }
}
