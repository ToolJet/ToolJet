import { Injectable } from '@nestjs/common';
import { AgentNodeResult, IAgentNodeService } from '../interfaces/IAgentNodeService';

@Injectable()
export class AgentNodeService implements IAgentNodeService {
  async executeAgentNode(): Promise<AgentNodeResult> {
    throw new Error('Method not implemented.');
  }
}
