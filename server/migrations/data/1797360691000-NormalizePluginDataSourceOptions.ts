import { MigrationInterface, QueryRunner } from 'typeorm';
import { decode } from 'js-base64';
import { EncryptionService } from '@modules/encryption/service';

const MIGRATION_NAME = 'NormalizePluginDataSourceOptions1797360691000';
const BATCH_SIZE = 500;

type ManifestOptions = Record<string, { encrypted?: boolean } | undefined>;
type PluginManifest = {
  'tj:encrypted'?: string[];
  options?: ManifestOptions;
  source?: { options?: ManifestOptions };
  properties?: unknown;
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
      continue;
    }
  }
  return null;
}

// Form fields can be nested, e.g. under a dropdown. `key` is the option key; the property name is the fallback.
function passwordFieldKeys(node: unknown, name?: string): string[] {
  if (!node || typeof node !== 'object') return [];
  const { type, key } = node as { type?: unknown; key?: unknown };
  const own = type === 'password' ? (typeof key === 'string' ? key : name) : undefined;
  const nested = Object.entries(node).flatMap(([childName, child]) => passwordFieldKeys(child, childName));
  return own ? [own, ...nested] : nested;
}

// `tj:encrypted` (tj:version manifests), `options.<key>.encrypted`, or a form field of type `password`.
function encryptedKeys(manifest: PluginManifest): string[] {
  const keys = new Set([
    ...(Array.isArray(manifest['tj:encrypted']) ? manifest['tj:encrypted'] : []),
    ...passwordFieldKeys(manifest.properties),
  ]);
  for (const options of [manifest.options, manifest.source?.options]) {
    for (const [key, meta] of Object.entries(options ?? {})) {
      if (meta?.encrypted) keys.add(key);
    }
  }
  return [...keys];
}

// Stores options a plugin manifest marks as encrypted the way a save through the data source form does.
export class NormalizePluginDataSourceOptions1797360691000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const encryption = new EncryptionService();

    const plugins: { id: string; data: Buffer }[] = await queryRunner.query(
      `SELECT p.id, f.data FROM plugins p JOIN files f ON f.id = p.manifest_file_id`
    );
    const encryptedKeysByPlugin = new Map<string, string[]>();
    let unreadableManifests = 0;
    for (const plugin of plugins) {
      const manifest = parseManifest(plugin.data);
      if (!manifest) {
        unreadableManifests++;
        continue;
      }
      const keys = encryptedKeys(manifest);
      if (keys.length) encryptedKeysByPlugin.set(String(plugin.id), keys);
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
        const keys = encryptedKeysByPlugin.get(String(row.plugin_id)) ?? [];
        let changed = false;

        for (const key of keys) {
          const option = options?.[key];
          if (!option || option.encrypted === true || option.value == null || option.value === '') continue;
          // Runtime decrypts credentials to strings; a non-string option would change type, so leave it for review.
          if (typeof option.value !== 'string') {
            skippedNonString++;
            continue;
          }
          const ciphertext = await encryption.encryptColumnValue('credentials', 'value', option.value);
          const [credential] = await queryRunner.query(
            `INSERT INTO credentials (value_ciphertext, created_at, updated_at) VALUES ($1, now(), now()) RETURNING id`,
            [ciphertext]
          );
          // Keep constant references visible in the form, git sync and export, as a form save does.
          const isConstantReference = /\{\{(constants|secrets)\./.test(option.value);
          options[key] = {
            credential_id: credential.id,
            encrypted: true,
            ...(isConstantReference && { workspace_constant: option.value }),
          };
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
      `${MIGRATION_NAME}: [SUCCESS] Options updated: ${encrypted}, non-string options left as is: ${skippedNonString}, unreadable plugin manifests: ${unreadableManifests}. Finished.`
    );
  }

  public async down(): Promise<void> {
    // No-op: the stored form is the one the data source form writes; reverting it is not needed.
  }
}
