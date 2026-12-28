import { Logger } from '@nestjs/common';
import { QueryRunner } from 'typeorm';

/**
 * Rolls back what is still open, for a catch block: there the connection may be gone or the transaction already
 * committed, and the error being handled is the one to report.
 */
export async function rollbackQuietly(queryRunner: QueryRunner, logger: Logger): Promise<void> {
  if (!queryRunner.isTransactionActive) return;
  await queryRunner.rollbackTransaction().catch((error: Error) => logger.error(`Rollback failed: ${error.message}`));
}
