import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { AppCommentThread, CommentThreadStatus } from '@entities/app_comment_thread.entity';
import { AppComment } from '@entities/app_comment.entity';

/** Joins `relation` as `alias` with only the user fields a comment response carries. */
const joinUser = <T>(query: SelectQueryBuilder<T>, relation: string, alias: string): SelectQueryBuilder<T> =>
  query.leftJoin(relation, alias).addSelect([`${alias}.id`, `${alias}.firstName`, `${alias}.lastName`]);

const escapeLike = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/** A component or page a thread can anchor to. A released version's rows are never written. */
export interface AnchorTarget {
  id: string;
  co_relation_id: string | null;
  versionId: string;
  released: boolean;
}

const RELEASED = `(v.status = 'PUBLISHED' OR a.current_version_id = v.id)`;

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
    status?: CommentThreadStatus,
    q?: string
  ): Promise<AppCommentThread[]> {
    const query = joinUser(this.createQueryBuilder('thread'), 'thread.creator', 'creator')
      .where('thread.app_id = :appId', { appId })
      .andWhere('thread.organization_id = :organizationId', { organizationId });
    if (status) query.andWhere('thread.status = :status', { status });
    const text = q?.trim();
    if (text) {
      query.andWhere(
        `EXISTS (SELECT 1 FROM app_comments hit WHERE hit.thread_id = thread.id AND hit.body ILIKE :pattern ESCAPE '\\')`,
        { pattern: `%${escapeLike(text)}%` }
      );
    }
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

  /** The distinct users mentioned in any comment of each thread. */
  async findMentionedUserIds(threadIds: string[]): Promise<Map<string, string[]>> {
    if (!threadIds.length) return new Map();
    const rows: Array<{ threadId: string; userIds: string[] }> = await this.manager.query(
      `SELECT c.thread_id AS "threadId", array_agg(DISTINCT m.user_id)::text[] AS "userIds"
         FROM app_comments c, unnest(c.mentions) AS m(user_id)
        WHERE c.thread_id = ANY($1::uuid[])
        GROUP BY c.thread_id`,
      [threadIds]
    );
    return new Map(rows.map(({ threadId, userIds }) => [threadId, userIds]));
  }

  /**
   * Which of `refs` (a co_relation_id, or the row's own id) still match a component or a page in any version of the
   * app.
   */
  async findKnownAnchorRefs(
    appId: string,
    refs: string[],
    manager: EntityManager = this.manager
  ): Promise<{ components: Set<string>; pages: Set<string> }> {
    const known = { components: new Set<string>(), pages: new Set<string>() };
    if (!refs.length) return known;
    const rows: Array<{ kind: 'components' | 'pages'; id: string; ref: string | null }> = await manager.query(
      `SELECT 'components' AS kind, c.id, c.co_relation_id AS ref FROM components c
         JOIN pages p ON p.id = c.page_id JOIN app_versions v ON v.id = p.app_version_id
        WHERE v.app_id = $1 AND (c.id = ANY($2::uuid[]) OR c.co_relation_id = ANY($2::uuid[]))
       UNION ALL
       SELECT 'pages', p.id, p.co_relation_id FROM pages p JOIN app_versions v ON v.id = p.app_version_id
        WHERE v.app_id = $1 AND (p.id = ANY($2::uuid[]) OR p.co_relation_id = ANY($2::uuid[]))`,
      [appId, refs]
    );
    for (const { kind, id, ref } of rows) {
      known[kind].add(id);
      if (ref) known[kind].add(ref);
    }
    return known;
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
  ): Promise<AnchorTarget | null> {
    const [row] = await manager.query(
      `SELECT c.id, c.co_relation_id, v.id AS "versionId", ${RELEASED} AS released
         FROM components c
         JOIN pages p ON p.id = c.page_id
         JOIN app_versions v ON v.id = p.app_version_id
         JOIN apps a ON a.id = v.app_id
        WHERE c.id = $1 AND v.app_id = $2`,
      [componentId, appId]
    );
    return row ?? null;
  }

  /**
   * The page, if it belongs to a version of this app: by its id, or (`byRef`) by a reference the API returned, which
   * is its co_relation_id or, for a released version, its id.
   */
  async findPageOfApp(
    ref: string,
    appId: string,
    byRef: boolean,
    manager: EntityManager = this.manager
  ): Promise<AnchorTarget | null> {
    const [row] = await manager.query(
      `SELECT p.id, p.co_relation_id, v.id AS "versionId", ${RELEASED} AS released
         FROM pages p
         JOIN app_versions v ON v.id = p.app_version_id
         JOIN apps a ON a.id = v.app_id
        WHERE v.app_id = $2 AND (p.id = $1 ${byRef ? 'OR p.co_relation_id = $1' : ''})
        ORDER BY (p.co_relation_id = $1) DESC NULLS LAST
        LIMIT 1`,
      [ref, appId]
    );
    return row ?? null;
  }

  /** Gives the page a co_relation_id if it has none; keeps one a concurrent request wrote first. */
  async assignPageCoRelationId(pageId: string, manager: EntityManager): Promise<string> {
    await manager.query('UPDATE pages SET co_relation_id = COALESCE(co_relation_id, gen_random_uuid()) WHERE id = $1', [
      pageId,
    ]);
    const [row] = await manager.query('SELECT co_relation_id FROM pages WHERE id = $1', [pageId]);
    return row.co_relation_id;
  }

  /** The edited times of an app and one of its versions, as text so they restore exactly. */
  async findEditedTimes(appId: string, versionId: string, manager: EntityManager) {
    const [row] = await manager.query(
      `SELECT v.updated_at::text AS "versionUpdatedAt", a.updated_at::text AS "appUpdatedAt"
         FROM app_versions v JOIN apps a ON a.id = v.app_id WHERE v.id = $1 AND a.id = $2`,
      [versionId, appId]
    );
    return row as { versionUpdatedAt: string; appUpdatedAt: string };
  }

  /** Puts back the edited times that database triggers moved when a row of the version was written. */
  async restoreEditedTimes(
    appId: string,
    versionId: string,
    { versionUpdatedAt, appUpdatedAt }: { versionUpdatedAt: string; appUpdatedAt: string },
    manager: EntityManager
  ): Promise<void> {
    // The version's trigger moves the app's time, so the app goes last.
    await manager.query('UPDATE app_versions SET updated_at = $1::timestamp WHERE id = $2', [
      versionUpdatedAt,
      versionId,
    ]);
    await manager.query('UPDATE apps SET updated_at = $1::timestamp WHERE id = $2', [appUpdatedAt, appId]);
  }

  /**
   * Active members of the workspace whose first or last name starts with `q` (everyone when `q` is empty), by name,
   * `limit` from `offset`. The candidates of a mention search, before the app access check. Emails are neither
   * searched nor returned.
   */
  async findMentionCandidates(
    organizationId: string,
    q: string,
    limit: number,
    offset: number
  ): Promise<Array<{ id: string; userType: string; firstName: string; lastName: string }>> {
    const prefix = `${escapeLike(q.trim().toLowerCase())}%`;
    return this.manager.query(
      `SELECT u.id, u.user_type AS "userType", u.first_name AS "firstName", u.last_name AS "lastName"
         FROM users u
         JOIN organization_users ou ON ou.user_id = u.id AND ou.organization_id = $1 AND ou.status = 'active'
        WHERE u.status = 'active' AND (lower(u.first_name) LIKE $2 OR lower(u.last_name) LIKE $2)
        ORDER BY lower(u.first_name), lower(u.last_name), u.id
        LIMIT $3 OFFSET $4`,
      [organizationId, prefix, limit, offset]
    );
  }

  /** Those of `userIds` who are active members of the workspace, with the user type the access check needs. */
  async findActiveMembers(organizationId: string, userIds: string[]): Promise<Array<{ id: string; userType: string }>> {
    if (!userIds.length) return [];
    return this.manager.query(
      `SELECT u.id, u.user_type AS "userType" FROM users u
         JOIN organization_users ou ON ou.user_id = u.id AND ou.organization_id = $1 AND ou.status = 'active'
        WHERE u.id = ANY($2::uuid[]) AND u.status = 'active'`,
      [organizationId, userIds]
    );
  }
}
