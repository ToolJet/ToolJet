import { Injectable, NotImplementedException } from '@nestjs/common';

/** CE stub: workflow runs are EE-only. */
@Injectable()
export class SyncRunService {
  async execute(): Promise<never> {
    throw new NotImplementedException();
  }

  async previewNode(): Promise<never> {
    throw new NotImplementedException();
  }
}
