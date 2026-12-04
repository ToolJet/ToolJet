import { Injectable } from '@nestjs/common';

@Injectable()
export class AgentEvalRunnerService {
  async run(runId: string): Promise<void> {
    throw new Error('Method not implemented.');
  }
}
