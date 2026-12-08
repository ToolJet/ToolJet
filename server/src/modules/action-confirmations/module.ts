import { Module } from '@nestjs/common';
import { ActionConfirmationsController } from './controller';
import { ActionConfirmationsService } from './service';

/** Password confirmation for admin and credential actions: the same in every edition. See AGENTS.md. */
@Module({
  providers: [ActionConfirmationsService],
  controllers: [ActionConfirmationsController],
  exports: [ActionConfirmationsService],
})
export class ActionConfirmationsModule {}
