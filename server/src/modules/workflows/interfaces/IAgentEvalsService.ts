import { User } from '@entities/user.entity';
import {
  AgentEvalCaseDto,
  AgentEvalCaseListResponseDto,
  AgentEvalImportResponseDto,
  AgentEvalSuiteDto,
  AgentEvalSuiteListResponseDto,
  AgentEvalTargetDto,
  CreateAgentEvalCaseDto,
  CreateAgentEvalSuiteDto,
  ImportAgentEvalCasesDto,
  UpdateAgentEvalCaseDto,
  UpdateAgentEvalSuiteDto,
} from '../dto/agent-evals.dto';

export interface IAgentEvalsService {
  list(organizationId: string): Promise<AgentEvalSuiteListResponseDto>;
  get(organizationId: string, id: string): Promise<AgentEvalSuiteDto>;
  create(user: User, dto: CreateAgentEvalSuiteDto): Promise<AgentEvalSuiteDto>;
  update(user: User, id: string, dto: UpdateAgentEvalSuiteDto): Promise<AgentEvalSuiteDto>;
  remove(organizationId: string, id: string): Promise<void>;
  target(organizationId: string, id: string): Promise<AgentEvalTargetDto>;
  listCases(organizationId: string, id: string): Promise<AgentEvalCaseListResponseDto>;
  createCase(user: User, id: string, dto: CreateAgentEvalCaseDto): Promise<AgentEvalCaseDto>;
  updateCase(user: User, id: string, caseId: string, dto: UpdateAgentEvalCaseDto): Promise<AgentEvalCaseDto>;
  removeCase(organizationId: string, id: string, caseId: string): Promise<void>;
  importCases(user: User, id: string, dto: ImportAgentEvalCasesDto): Promise<AgentEvalImportResponseDto>;
}
