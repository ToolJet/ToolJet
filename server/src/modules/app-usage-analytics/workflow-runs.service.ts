import { Injectable, NotImplementedException } from '@nestjs/common';
import {
  AnalyticsRangeQueryDto,
  AnalyticsSeriesQueryDto,
  RunSeriesResponseDto,
  WorkflowSummaryResponseDto,
  WorkflowsListQueryDto,
  WorkflowsListResponseDto,
  WorkflowsSummaryResponseDto,
} from './dto';

/** Workflow run analytics is an EE/Cloud feature; the CE build only carries this contract. */
@Injectable()
export class WorkflowRunsAnalyticsService {
  async getSummary(_workspaceId: string, _query: AnalyticsRangeQueryDto): Promise<WorkflowsSummaryResponseDto> {
    throw new NotImplementedException();
  }

  async getRuns(_workspaceId: string, _query: AnalyticsSeriesQueryDto): Promise<RunSeriesResponseDto> {
    throw new NotImplementedException();
  }

  async getWorkflows(_workspaceId: string, _query: WorkflowsListQueryDto): Promise<WorkflowsListResponseDto> {
    throw new NotImplementedException();
  }

  async getWorkflowSummary(
    _workspaceId: string,
    _workflowId: string,
    _query: AnalyticsRangeQueryDto
  ): Promise<WorkflowSummaryResponseDto> {
    throw new NotImplementedException();
  }

  async getWorkflowRuns(
    _workspaceId: string,
    _workflowId: string,
    _query: AnalyticsSeriesQueryDto
  ): Promise<RunSeriesResponseDto> {
    throw new NotImplementedException();
  }
}
