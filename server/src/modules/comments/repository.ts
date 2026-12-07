import { Injectable } from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { AppCommentThread } from '@entities/app_comment_thread.entity';
import { AppComment } from '@entities/app_comment.entity';

@Injectable()
export class CommentThreadsRepository extends Repository<AppCommentThread> {
  constructor(private readonly dataSource: DataSource) {
    super(AppCommentThread, dataSource.createEntityManager());
  }

  /** The thread's app id, or null when the thread does not exist in this workspace. */
  async findThreadAppId(threadId: string, organizationId: string): Promise<string | null> {
    const thread = await this.findOne({ select: { appId: true }, where: { id: threadId, organizationId } });
    return thread?.appId ?? null;
  }

  /** The app id of the comment's thread, or null when the comment does not exist in this workspace. */
  async findCommentAppId(commentId: string, organizationId: string): Promise<string | null> {
    const row = await this.manager
      .createQueryBuilder(AppComment, 'comment')
      .innerJoin('comment.thread', 'thread')
      .select('thread.app_id', 'appId')
      .where('comment.id = :commentId', { commentId })
      .andWhere('thread.organization_id = :organizationId', { organizationId })
      .getRawOne<{ appId: string }>();
    return row?.appId ?? null;
  }
}
