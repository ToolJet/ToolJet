import { User } from '@entities/user.entity';
import { UserPermissions } from '@modules/ability/types';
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
  CreateAgentEvalCaseDto,
  CreateAgentEvalSuiteDto,
  ImportAgentEvalCasesDto,
  StartAgentEvalRunDto,
  UpdateAgentEvalCaseDto,
  UpdateAgentEvalSuiteDto,
} from '../dto/agent-evals.dto';

/** Who is calling: the session user and the permissions resolved for the request by the ability guard. */
export interface AgentEvalCaller {
  user: User;
  permissions: UserPermissions;
}

export interface IAgentEvalsService {
  list(caller: AgentEvalCaller): Promise<AgentEvalSuiteListResponseDto>;
  get(caller: AgentEvalCaller, id: string): Promise<AgentEvalSuiteDto>;
  create(caller: AgentEvalCaller, dto: CreateAgentEvalSuiteDto): Promise<AgentEvalSuiteDto>;
  update(caller: AgentEvalCaller, id: string, dto: UpdateAgentEvalSuiteDto): Promise<AgentEvalSuiteDto>;
  remove(caller: AgentEvalCaller, id: string): Promise<void>;
  target(caller: AgentEvalCaller, id: string): Promise<AgentEvalTargetDto>;
  workflowAgentNodes(caller: AgentEvalCaller, workflowId: string): Promise<AgentEvalWorkflowAgentNodesDto>;
  modelSources(caller: AgentEvalCaller): Promise<AgentEvalModelSourcesDto>;
  listCases(caller: AgentEvalCaller, id: string): Promise<AgentEvalCaseListResponseDto>;
  createCase(caller: AgentEvalCaller, id: string, dto: CreateAgentEvalCaseDto): Promise<AgentEvalCaseDto>;
  updateCase(
    caller: AgentEvalCaller,
    id: string,
    caseId: string,
    dto: UpdateAgentEvalCaseDto
  ): Promise<AgentEvalCaseDto>;
  removeCase(caller: AgentEvalCaller, id: string, caseId: string): Promise<void>;
  importCases(caller: AgentEvalCaller, id: string, dto: ImportAgentEvalCasesDto): Promise<AgentEvalImportResponseDto>;
  startRun(caller: AgentEvalCaller, id: string, dto: StartAgentEvalRunDto): Promise<AgentEvalRunSummaryDto>;
  listRuns(caller: AgentEvalCaller, id: string): Promise<AgentEvalRunListResponseDto>;
  getRun(caller: AgentEvalCaller, id: string, runId: string): Promise<AgentEvalRunDto>;
  cancelRun(caller: AgentEvalCaller, id: string, runId: string): Promise<AgentEvalRunSummaryDto>;
}
