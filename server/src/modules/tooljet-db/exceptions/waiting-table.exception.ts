import { BadRequestException } from '@nestjs/common';

/** The table has raw SQL that runs only when a person pulls it. Nothing was recorded or run. */
export class WaitingTableException extends BadRequestException {
  constructor(public readonly migrationName: string) {
    super(`its raw SQL migration "${migrationName}" has not run here; pull to apply it`);
  }
}
