import { CreateBranchResponseDto } from '../dto';
import { WorkspacePullResponseDto } from '../dto';
import {
  WorkspaceBranchListResponse,
  CheckUpdatesResponse,
  BranchReviewStatusResponse,
  BranchUncommittedStatus,
} from './IService';

export interface IWorkspaceBranchController {
  list(user: any): Promise<WorkspaceBranchListResponse>;
  create(user: any, dto: any): Promise<CreateBranchResponseDto>;
  switchBranch(user: any, branchId: string): Promise<{ success: boolean }>;
  deleteBranch(user: any, branchId: string): Promise<{ enqueued: boolean }>;
  pushWorkspace(user: any, dto: any): Promise<{ success: boolean }>;
  pullWorkspace(user: any): Promise<WorkspacePullResponseDto>;
  checkForUpdates(user: any, branch: string): Promise<CheckUpdatesResponse>;
  getUncommittedStatus(user: any, branchId: string): Promise<BranchUncommittedStatus>;
  listRemoteBranches(user: any): Promise<{ branches: any[] }>;
  getPullRequests(user: any): Promise<any>;
  getBranchReviewStatus(user: any, branchId: string): Promise<BranchReviewStatusResponse>;
  retryReviewStatus(user: any, branchId: string): Promise<void>;
  pullModule(user: any, dto: any): Promise<{ success: boolean; draftVersionId: string | null }>;
}
