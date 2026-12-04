import { Injectable } from '@nestjs/common';
import { AgentModelList, AgentNodeResult, IAgentNodeService } from '../interfaces/IAgentNodeService';

@Injectable()
export class AgentNodeService implements IAgentNodeService {
  async executeAgentNode(): Promise<AgentNodeResult> {
    throw new Error('Method not implemented.');
  }

  async listModels(): Promise<AgentModelList> {
    throw new Error('Method not implemented.');
  }
}
