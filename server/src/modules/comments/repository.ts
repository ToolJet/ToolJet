import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager, In, Repository, SelectQueryBuilder } from 'typeorm';
import { AppCommentThread, CommentThreadStatus } from '@entities/app_comment_thread.entity';
import { AppComment } from '@entities/app_comment.entity';
import { OrganizationUser } from '@entities/organization_user.entity';
import { WORKSPACE_USER_STATUS } from '@modules/users/constants/lifecycle';

/** Joins `relation` as `alias` with only the user fields a comment response carries. */
const joinUser = <T>(query: SelectQueryBuilder<T>, relation: string, alias: string): SelectQueryBuilder<T> =>
  query.leftJoin(relation, alias).addSelect([`${alias}.id`, `${alias}.firstName`, `${alias}.lastName`]);

export interface ThreadActivity {
  commentCount: number;
  lastActivityAt: Date;
}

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

  async findThreadsOfApp(
    appId: string,
    organizationId: string,
    status?: CommentThreadStatus
  ): Promise<AppCommentThread[]> {
    const query = joinUser(this.createQueryBuilder('thread'), 'thread.creator', 'creator')
      .where('thread.app_id = :appId', { appId })
      .andWhere('thread.organization_id = :organizationId', { organizationId });
    if (status) query.andWhere('thread.status = :status', { status });
    return query.getMany();
  }

  /** Comment count and latest comment time per thread. */
  async findThreadActivity(threadIds: string[]): Promise<Map<string, ThreadActivity>> {
    if (!threadIds.length) return new Map();
    const rows = await this.manager
      .createQueryBuilder(AppComment, 'comment')
      .select('comment.thread_id', 'threadId')
      .addSelect('COUNT(*)::int', 'commentCount')
      .addSelect('MAX(comment.created_at)', 'lastActivityAt')
      .where('comment.thread_id IN (:...threadIds)', { threadIds })
      .groupBy('comment.thread_id')
      .getRawMany<{ threadId: string; commentCount: number; lastActivityAt: Date }>();
    return new Map(rows.map(({ threadId, ...activity }) => [threadId, activity]));
  }

  /** The oldest comment of each thread, with its author. */
  async findFirstComments(threadIds: string[]): Promise<AppComment[]> {
    if (!threadIds.length) return [];
    return joinUser(this.manager.createQueryBuilder(AppComment, 'comment'), 'comment.user', 'user')
      .distinctOn(['comment.thread_id'])
      .where('comment.thread_id IN (:...threadIds)', { threadIds })
      .orderBy('comment.thread_id')
      .addOrderBy('comment.created_at', 'ASC')
      .getMany();
  }

  /** The thread with its creator and its comments, oldest first. */
  async findThreadWithComments(threadId: string, manager: EntityManager = this.manager): Promise<AppCommentThread> {
    const query = joinUser(manager.createQueryBuilder(AppCommentThread, 'thread'), 'thread.creator', 'creator')
      .leftJoinAndSelect('thread.comments', 'comment')
      .where('thread.id = :threadId', { threadId })
      .orderBy('comment.created_at', 'ASC');
    return joinUser(query, 'comment.user', 'user').getOneOrFail();
  }

  async findThreadWithCreator(threadId: string, manager: EntityManager = this.manager): Promise<AppCommentThread> {
    return joinUser(manager.createQueryBuilder(AppCommentThread, 'thread'), 'thread.creator', 'creator')
      .where('thread.id = :threadId', { threadId })
      .getOneOrFail();
  }

  async findCommentWithUser(commentId: string, manager: EntityManager = this.manager): Promise<AppComment> {
    return joinUser(manager.createQueryBuilder(AppComment, 'comment'), 'comment.user', 'user')
      .where('comment.id = :commentId', { commentId })
      .getOneOrFail();
  }

  /** The component, if it belongs to a version of this app. */
  async findComponentOfApp(
    componentId: string,
    appId: string,
    manager: EntityManager = this.manager
  ): Promise<{ id: string; co_relation_id: string | null } | null> {
    const [row] = await manager.query(
      `SELECT c.id, c.co_relation_id FROM components c
         JOIN pages p ON p.id = c.page_id
         JOIN app_versions v ON v.id = p.app_version_id
        WHERE c.id = $1 AND v.app_id = $2`,
      [componentId, appId]
    );
    return row ?? null;
  }

  /**
   * Active members of the workspace whose first name, last name or email starts with `q` (everyone when `q` is
   * empty), by name, at most `limit`. The candidates of a mention search, before the app access check.
   */
  async findMentionCandidates(
    organizationId: string,
    q: string,
    limit: number
  ): Promise<Array<{ id: string; userType: string; firstName: string; lastName: string; email: string }>> {
    const prefix = `${q
      .trim()
      .toLowerCase()
      .replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    return this.manager.query(
      `SELECT u.id, u.user_type AS "userType", u.first_name AS "firstName", u.last_name AS "lastName", u.email
         FROM users u
         JOIN organization_users ou ON ou.user_id = u.id AND ou.organization_id = $1 AND ou.status = 'active'
        WHERE u.status = 'active'
          AND (lower(u.first_name) LIKE $2 OR lower(u.last_name) LIKE $2 OR lower(u.email) LIKE $2)
        ORDER BY lower(u.first_name), lower(u.last_name), u.email
        LIMIT $3`,
      [organizationId, prefix, limit]
    );
  }

  /** Those of `userIds` who are active members of the workspace. */
  async findActiveMemberIds(organizationId: string, userIds: string[]): Promise<string[]> {
    if (!userIds.length) return [];
    const members = await this.manager.find(OrganizationUser, {
      select: { userId: true },
      where: { organizationId, userId: In(userIds), status: WORKSPACE_USER_STATUS.ACTIVE },
    });
    return members.map(({ userId }) => userId);
  }
}
