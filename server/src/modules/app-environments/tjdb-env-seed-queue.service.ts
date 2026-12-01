import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

export type TjdbEnvSeedTarget = { organizationId: string; environmentId: string };

// CE stub. Environments can't be enabled without the multi-environment licence, so nothing is copied.
@Injectable()
export class TjdbEnvSeedQueueService {
  async seed(
    _environments: TjdbEnvSeedTarget[],
    _user: { id: string; organizationId: string },
    _manager: EntityManager
  ): Promise<number> {
    return 0;
  }
}
