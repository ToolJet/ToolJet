import { Injectable, CanActivate, ExecutionContext, BadRequestException, NotFoundException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { User } from '@entities/user.entity';
import { CommentThreadsRepository } from '../repository';

/**
 * For routes addressed by `:threadId` or `:commentId`: resolves the thread's app within the caller's workspace and
 * sets it as `tj_resource_id`, so FeatureAbilityGuard checks the caller's access to that app. A thread of another
 * workspace is not found. Runs after JwtAuthGuard and before pipes, so it validates the id itself.
 */
@Injectable()
export class ValidateCommentThreadGuard implements CanActivate {
  constructor(private readonly commentThreadsRepository: CommentThreadsRepository) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const { threadId, commentId } = request.params as { threadId?: string; commentId?: string };
    const { organizationId } = request.user as User;

    const id = threadId ?? commentId;
    if (!id || !isUUID(id)) {
      throw new BadRequestException('A valid thread or comment id must be provided');
    }

    const appId = threadId
      ? await this.commentThreadsRepository.findThreadAppId(threadId, organizationId)
      : await this.commentThreadsRepository.findCommentAppId(commentId, organizationId);
    if (!appId) {
      throw new NotFoundException(threadId ? 'Comment thread not found' : 'Comment not found');
    }

    request.tj_resource_id = appId;
    return true;
  }
}
