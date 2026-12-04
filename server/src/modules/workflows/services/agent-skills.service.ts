import { Injectable } from '@nestjs/common';
import { IAgentSkillsService } from '../interfaces/IAgentSkillsService';
import { AgentSkillDto, AgentSkillListResponseDto, AgentSkillUsagesResponseDto } from '../dto/agent-skills.dto';

@Injectable()
export class AgentSkillsService implements IAgentSkillsService {
  async list(): Promise<AgentSkillListResponseDto> {
    throw new Error('Method not implemented.');
  }
  async get(): Promise<AgentSkillDto> {
    throw new Error('Method not implemented.');
  }
  async create(): Promise<AgentSkillDto> {
    throw new Error('Method not implemented.');
  }
  async update(): Promise<AgentSkillDto> {
    throw new Error('Method not implemented.');
  }
  async remove(): Promise<void> {
    throw new Error('Method not implemented.');
  }
  async usages(): Promise<AgentSkillUsagesResponseDto> {
    throw new Error('Method not implemented.');
  }
}
