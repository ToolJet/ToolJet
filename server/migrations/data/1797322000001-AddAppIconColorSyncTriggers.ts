import { QueryRunner } from 'typeorm';
import { DataMigration } from '../../src/migration-helpers/migration-mode';

/**
 * Keeps app_versions.icon_color equal across an app's version rows, the way propagate_app_version_metadata
 * does for icon: a write on the draft fans to the other version rows, and a published row takes the draft's
 * value on insert or publish. Separate functions on purpose: propagate_app_version_metadata is dropped and
 * recreated by earlier migrations, so an edit there would be reverted.
 *
 * Triggers take a lock on app_versions, so they are created in beforeCommit().
 */
export class AddAppIconColorSyncTriggers1797322000001 implements DataMigration {
  public async up(): Promise<void> {
    // No rows to change: icon_color starts NULL for every app.
  }

  public async beforeCommit(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION public.propagate_app_icon_color() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          -- The UPDATE below re-fires this trigger at depth 2.
          IF pg_trigger_depth() > 1 THEN RETURN NEW; END IF;
          IF NEW.version_type::text <> 'version' OR NEW.status::text <> 'DRAFT' OR NEW.is_stub THEN RETURN NEW; END IF;
          UPDATE app_versions SET icon_color = NEW.icon_color
          WHERE app_id = NEW.app_id AND version_type = 'version' AND is_stub = false AND id <> NEW.id
            AND icon_color IS DISTINCT FROM NEW.icon_color;
          RETURN NEW; END; $$
    `);
    // BEFORE trigger that only mutates NEW: no writes, cannot recurse.
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION public.sync_published_app_icon_color_from_draft() RETURNS trigger LANGUAGE plpgsql AS $$
        DECLARE d RECORD;
        BEGIN
          IF NEW.version_type::text <> 'version' OR NEW.status::text <> 'PUBLISHED' OR NEW.is_stub THEN RETURN NEW; END IF;
          SELECT icon_color INTO d FROM app_versions
          WHERE app_id = NEW.app_id AND version_type = 'version' AND status = 'DRAFT' AND is_stub = false
          ORDER BY is_synced DESC, updated_at DESC LIMIT 1;
          IF FOUND THEN NEW.icon_color := d.icon_color; END IF;
          RETURN NEW; END; $$
    `);
    // Guarded rather than DROP + CREATE: data migrations may not drop.
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_propagate_app_icon_color') THEN
          CREATE TRIGGER trg_propagate_app_icon_color
            AFTER UPDATE OF icon_color, is_stub ON app_versions
            FOR EACH ROW
            WHEN (OLD.icon_color IS DISTINCT FROM NEW.icon_color OR OLD.is_stub IS DISTINCT FROM NEW.is_stub)
            EXECUTE FUNCTION propagate_app_icon_color();
        END IF;
        -- A WHEN clause referencing OLD is invalid for INSERT, so the insert path has its own trigger. It skips NULL
        -- colours: a draft inserted by a release that predates icon_color must not wipe the app's other rows.
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_propagate_app_icon_color_insert') THEN
          CREATE TRIGGER trg_propagate_app_icon_color_insert
            AFTER INSERT ON app_versions
            FOR EACH ROW
            WHEN (NEW.icon_color IS NOT NULL)
            EXECUTE FUNCTION propagate_app_icon_color();
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_sync_published_app_icon_color_from_draft') THEN
          CREATE TRIGGER trg_sync_published_app_icon_color_from_draft
            BEFORE INSERT OR UPDATE OF icon_color, status ON app_versions
            FOR EACH ROW
            EXECUTE FUNCTION sync_published_app_icon_color_from_draft();
        END IF;
      END $$
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TRIGGER IF EXISTS trg_sync_published_app_icon_color_from_draft ON app_versions`);
    await queryRunner.query(`DROP TRIGGER IF EXISTS trg_propagate_app_icon_color_insert ON app_versions`);
    await queryRunner.query(`DROP TRIGGER IF EXISTS trg_propagate_app_icon_color ON app_versions`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS sync_published_app_icon_color_from_draft()`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS propagate_app_icon_color()`);
  }
}
