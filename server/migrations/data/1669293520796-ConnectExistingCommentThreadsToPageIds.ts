import { MigrationInterface, QueryRunner } from 'typeorm';
import { AppVersion } from '@entities/app_version.entity'; // migration-import-allowed: pre-cutoff migration; its entity reads predate the rule

export class ConnectExistingCommentThreadsToPageIds1669293520796 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const entityManager = queryRunner.manager;
    const threads: { id: string; app_versions_id: string }[] = await queryRunner.query(
      'SELECT id, app_versions_id FROM threads'
    );
    for (const thread of threads) {
      const appVersion = await entityManager.findOne(AppVersion, {
        where: {
          id: thread.app_versions_id,
        },
      });
      if (appVersion?.definition) {
        const pageId = Object.keys(appVersion.definition.pages)?.[0];
        await queryRunner.query('UPDATE threads SET page_id = $1 WHERE id = $2', [pageId, thread.id]);
      }
    }
  }
  public async down(queryRunner: QueryRunner): Promise<void> {}
}
