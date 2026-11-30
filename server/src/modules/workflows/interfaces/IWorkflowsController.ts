import { User } from '@entities/user.entity';
import { AppCreateDto } from '@modules/apps/dto';
import { WorkflowConsumersResponseDto } from '@modules/workflows/dto/workflow-consumers-response.dto';
import { AgentModelsQueryDto, AgentModelsResponseDto } from '@modules/workflows/dto/agent-models.dto';

export interface IWorkflowsController {
  create(user: User, appCreateDto: AppCreateDto): Promise<any>;
  consumers(user: User, id: string): Promise<WorkflowConsumersResponseDto>;
  agentModels(user: User, id: string, query: AgentModelsQueryDto): Promise<AgentModelsResponseDto>;
}
