// migration-lint: allow-destructive the unique constraint is on pinned_constants, a table this migration creates
import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPinnedConstants1796190357942 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS pinned_constants (
        id uuid NOT NULL DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        organization_constant_id uuid NOT NULL,
        position int NOT NULL,
        pinned_at timestamp NOT NULL DEFAULT now(),
        PRIMARY KEY (id),
        CONSTRAINT uq_pinned_constants_user_constant UNIQUE (user_id, organization_constant_id),
        CONSTRAINT fk_pinned_constants_user
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_pinned_constants_constant
          FOREIGN KEY (organization_constant_id) REFERENCES organization_constants(id) ON DELETE CASCADE
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS pinned_constants`);
  }
}
