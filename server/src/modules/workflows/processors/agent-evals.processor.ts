import { Injectable } from '@nestjs/common';
import { Job } from 'bullmq';

@Injectable()
export class AgentEvalsProcessor {
  async process(job: Job<{ runId: string }>): Promise<void> {
    throw new Error('Method not implemented.');
  }
}
