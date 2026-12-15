import { MigrationInterface, QueryRunner } from 'typeorm';
import { decode } from 'js-base64';
import { EncryptionService } from '@modules/encryption/service';

const MIGRATION_NAME = 'EncryptPlainTextPluginDataSourceSecrets1797360691000';
const BATCH_SIZE = 500;

type ManifestOptions = Record<string, { encrypted?: boolean } | undefined>;
type PluginManifest = {
  'tj:encrypted'?: string[];
  options?: ManifestOptions;
  source?: { options?: ManifestOptions };
};
type StoredOption = { value?: unknown; encrypted?: boolean; credential_id?: string };
type OptionsRow = { id: string; plugin_id: string; options: Record<string, StoredOption> | null };

// Plugin manifests are stored base64-encoded (see data-queries/serialization.helper.ts); fall back to raw JSON.
function parseManifest(data: Buffer): PluginManifest | null {
  const text = data.toString('utf8');
  for (const candidate of [() => decode(text), () => text]) {
    try {
      return JSON.parse(candidate());
    } catch {
      // try next encoding
    }
  }
  return null;
}

// Same fields the data source form treats as secret: `tj:encrypted` (tj:version manifests) or `options.<key>.encrypted`.
function secretKeys(manifest: PluginManifest): string[] {
  const keys = new Set(manifest['tj:encrypted'] ?? []);
  for (const options of [manifest.options, manifest.source?.options]) {
    for (const [key, meta] of Object.entries(options ?? {})) {
      if (meta?.encrypted) keys.add(key);
    }
  }
  return [...keys];
}

/**
 * The data source form sent `encrypted: false` for camelCase secret fields (e.g. `apiKey`) of
 * marketplace plugins, so they were saved as plain text. The form is fixed; this encrypts the
 * values saved before the fix, the same way a save through the form does today.
 */
export class EncryptPlainTextPluginDataSourceSecrets1797360691000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const encryption = new EncryptionService();

    const plugins: { id: string; data: Buffer }[] = await queryRunner.query(
      `SELECT p.id, f.data FROM plugins p JOIN files f ON f.id = p.manifest_file_id`
    );
    const secretKeysByPlugin = new Map<string, string[]>();
    for (const plugin of plugins) {
      const manifest = parseManifest(plugin.data);
      const keys = manifest ? secretKeys(manifest) : [];
      if (keys.length) secretKeysByPlugin.set(String(plugin.id), keys);
    }

    const [{ count }] = await queryRunner.query(
      `SELECT count(*)::int AS count
       FROM data_source_version_options dsvo
       JOIN data_source_versions dsv ON dsv.id = dsvo.data_source_version_id
       JOIN data_sources ds ON ds.id = dsv.data_source_id
       WHERE ds.plugin_id IS NOT NULL`
    );
    console.log(`${MIGRATION_NAME}: [START] Plugin data source options to check: ${count}`);

    let checked = 0;
    let encrypted = 0;
    let skippedNonString = 0;
    let lastId = '00000000-0000-0000-0000-000000000000';

    for (;;) {
      const rows: OptionsRow[] = await queryRunner.query(
        `SELECT dsvo.id, ds.plugin_id, dsvo.options
         FROM data_source_version_options dsvo
         JOIN data_source_versions dsv ON dsv.id = dsvo.data_source_version_id
         JOIN data_sources ds ON ds.id = dsv.data_source_id
         WHERE ds.plugin_id IS NOT NULL AND dsvo.id > $1
         ORDER BY dsvo.id
         LIMIT $2`,
        [lastId, BATCH_SIZE]
      );
      if (!rows.length) break;

      for (const row of rows) {
        const options = row.options;
        const keys = secretKeysByPlugin.get(String(row.plugin_id)) ?? [];
        let changed = false;

        for (const key of keys) {
          const option = options?.[key];
          if (!option || option.encrypted === true || option.value === undefined || option.value === '') continue;
          // Runtime decrypts credentials to strings; a non-string secret would change type, so leave it for review.
          if (typeof option.value !== 'string') {
            skippedNonString++;
            continue;
          }
          const ciphertext = await encryption.encryptColumnValue('credentials', 'value', option.value);
          const [credential] = await queryRunner.query(
            `INSERT INTO credentials (value_ciphertext, created_at, updated_at) VALUES ($1, now(), now()) RETURNING id`,
            [ciphertext]
          );
          options[key] = { credential_id: credential.id, encrypted: true };
          changed = true;
          encrypted++;
        }

        if (changed) {
          await queryRunner.query(`UPDATE data_source_version_options SET options = $1::jsonb WHERE id = $2`, [
            JSON.stringify(options),
            row.id,
          ]);
        }
      }

      checked += rows.length;
      lastId = rows[rows.length - 1].id;
      console.log(
        `${MIGRATION_NAME}: [PROGRESS] ${checked}/${count} (${count ? Math.round((checked / count) * 100) : 100}%)`
      );
    }

    console.log(
      `${MIGRATION_NAME}: [SUCCESS] Secrets encrypted: ${encrypted}, non-string secrets left as is: ${skippedNonString}. Finished.`
    );
  }

  public async down(): Promise<void> {
    // No-op: writing the secrets back as plain text would expose them again.
  }
}
