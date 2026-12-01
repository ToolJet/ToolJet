import { User } from '@entities/user.entity';
import {
  AgentSkillDto,
  AgentSkillListResponseDto,
  AgentSkillUsagesResponseDto,
  CreateAgentSkillDto,
  UpdateAgentSkillDto,
} from '../dto/agent-skills.dto';

export interface IAgentSkillsService {
  list(organizationId: string): Promise<AgentSkillListResponseDto>;
  get(organizationId: string, id: string): Promise<AgentSkillDto>;
  create(user: User, dto: CreateAgentSkillDto): Promise<AgentSkillDto>;
  update(user: User, id: string, dto: UpdateAgentSkillDto): Promise<AgentSkillDto>;
  remove(organizationId: string, id: string): Promise<void>;
  usages(organizationId: string, id: string): Promise<AgentSkillUsagesResponseDto>;
}
