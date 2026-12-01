import { Injectable } from '@nestjs/common';
import { IAgentEvalsService } from '../interfaces/IAgentEvalsService';
import {
  AgentEvalCaseDto,
  AgentEvalModelSourcesDto,
  AgentEvalWorkflowAgentNodesDto,
  AgentEvalCaseListResponseDto,
  AgentEvalImportResponseDto,
  AgentEvalRunDto,
  AgentEvalRunListResponseDto,
  AgentEvalRunSummaryDto,
  AgentEvalSuiteDto,
  AgentEvalSuiteListResponseDto,
  AgentEvalTargetDto,
} from '../dto/agent-evals.dto';

@Injectable()
export class AgentEvalsService implements IAgentEvalsService {
  async list(): Promise<AgentEvalSuiteListResponseDto> {
    throw new Error('Method not implemented.');
  }
  async get(): Promise<AgentEvalSuiteDto> {
    throw new Error('Method not implemented.');
  }
  async create(): Promise<AgentEvalSuiteDto> {
    throw new Error('Method not implemented.');
  }
  async update(): Promise<AgentEvalSuiteDto> {
    throw new Error('Method not implemented.');
  }
  async remove(): Promise<void> {
    throw new Error('Method not implemented.');
  }
  async target(): Promise<AgentEvalTargetDto> {
    throw new Error('Method not implemented.');
  }
  async workflowAgentNodes(): Promise<AgentEvalWorkflowAgentNodesDto> {
    throw new Error('Method not implemented.');
  }
  async modelSources(): Promise<AgentEvalModelSourcesDto> {
    throw new Error('Method not implemented.');
  }
  async listCases(): Promise<AgentEvalCaseListResponseDto> {
    throw new Error('Method not implemented.');
  }
  async createCase(): Promise<AgentEvalCaseDto> {
    throw new Error('Method not implemented.');
  }
  async updateCase(): Promise<AgentEvalCaseDto> {
    throw new Error('Method not implemented.');
  }
  async removeCase(): Promise<void> {
    throw new Error('Method not implemented.');
  }
  async importCases(): Promise<AgentEvalImportResponseDto> {
    throw new Error('Method not implemented.');
  }
  async startRun(): Promise<AgentEvalRunSummaryDto> {
    throw new Error('Method not implemented.');
  }
  async listRuns(): Promise<AgentEvalRunListResponseDto> {
    throw new Error('Method not implemented.');
  }
  async getRun(): Promise<AgentEvalRunDto> {
    throw new Error('Method not implemented.');
  }
  async cancelRun(): Promise<AgentEvalRunSummaryDto> {
    throw new Error('Method not implemented.');
  }
}
