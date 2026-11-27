import { Injectable } from '@nestjs/common';
import { AgentNodeResult, IAgentNodeService } from '../interfaces/IAgentNodeService';

@Injectable()
export class AgentNodeService implements IAgentNodeService {
  // Takes no parameters: a method with fewer parameters still implements the interface.
  async executeAgentNode(): Promise<AgentNodeResult> {
    throw new Error('Method not implemented.');
  }
}
