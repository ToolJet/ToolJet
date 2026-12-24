/// <reference types="jest" />
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { v4 as uuidv4 } from 'uuid';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { ImportAppDto, ImportResourcesDto } from '@dto/import-resources.dto';
import { CloneAppDto, CloneResourcesDto } from '@dto/clone-resources.dto';
import { ExportResourcesDto } from '@dto/export-resources.dto';
import { FeatureAbilityFactory, FeatureAbility } from '@modules/import-export-resources/ability/app';
import { FEATURE_KEY } from '@modules/import-export-resources/constants';
import { MODULES } from '@modules/app/constants/modules';
import { APP_TYPES } from '@modules/apps/constants';
import { App } from '@entities/app.entity';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { buildAbilityViaFactory, expectFeatures } from 'test-helper';

// Import and clone create an app from a user-supplied name that becomes the app name
// directly (app-import-export.service.ts: schemaUnifiedAppParams.name = appName). Like the
// create/edit DTOs, that name must stay free of the '/' and '\' git path separators —
// otherwise it splits into nested git folders and silently vanishes on the next pull.
/** @group platform */
describe('Import/Clone app name path-separator restriction (DTO)', () => {
  describe('ImportAppDto', () => {
    const appNameError = async (dto: object) => {
      const errors = await validate(dto);
      return errors.find((error) => error.property === 'appName');
    };

    it('should reject an appName containing "/"', async () => {
      const dto = plainToInstance(ImportAppDto, { definition: {}, appName: 'local/snowflake' });
      expect((await appNameError(dto))?.constraints).toHaveProperty('matches');
    });

    it('should reject an appName containing "\\"', async () => {
      const dto = plainToInstance(ImportAppDto, { definition: {}, appName: 'local\\snowflake' });
      expect((await appNameError(dto))?.constraints).toHaveProperty('matches');
    });

    it('should accept a separator-free appName', async () => {
      const dto = plainToInstance(ImportAppDto, { definition: {}, appName: 'local-snowflake' });
      expect(await appNameError(dto)).toBeUndefined();
    });

    // appName is intentionally allowed to be empty: it falls back to the definition's name
    // for git-enabled/device imports (app-import-export.service.ts allows !appName).
    it('should accept an empty appName', async () => {
      const dto = plainToInstance(ImportAppDto, { definition: {}, appName: '' });
      expect(await appNameError(dto)).toBeUndefined();
    });
  });

  describe('CloneAppDto', () => {
    const nameError = async (dto: object) => {
      const errors = await validate(dto);
      return errors.find((error) => error.property === 'name');
    };

    const validId = '11111111-1111-1111-1111-111111111111';

    it('should reject a clone name containing "/"', async () => {
      const dto = plainToInstance(CloneAppDto, { id: validId, name: 'local/snowflake' });
      expect((await nameError(dto))?.constraints).toHaveProperty('matches');
    });

    it('should reject a clone name containing "\\"', async () => {
      const dto = plainToInstance(CloneAppDto, { id: validId, name: 'local\\snowflake' });
      expect((await nameError(dto))?.constraints).toHaveProperty('matches');
    });

    it('should accept a separator-free clone name', async () => {
      const dto = plainToInstance(CloneAppDto, { id: validId, name: 'local-snowflake' });
      expect(await nameError(dto)).toBeUndefined();
    });
  });

  // ImportResourcesDto.tooljet_database runs every item through the same ajv-compiled
  // 3.0.3/tooljet_database.json schema the unsupported-column-type gate's DTO enum lives in - so
  // an import payload naming an unsupported data_type never reaches the import service at all.
  describe('ImportResourcesDto.tooljet_database (unsupported column type schema gate)', () => {
    function buildDto(dataType: string) {
      return plainToInstance(ImportResourcesDto, {
        organization_id: uuidv4(),
        tooljet_version: '3.0.0',
        app: [],
        tooljet_database: [
          {
            id: uuidv4(),
            table_name: 'gate_import_tbl',
            schema: {
              columns: [
                {
                  column_name: 'tags',
                  data_type: dataType,
                  constraints_type: { is_not_null: false, is_primary_key: false, is_unique: false },
                },
              ],
              foreign_keys: [],
            },
          },
        ],
      });
    }

    const tjdbError = async (dto: object) => {
      const errors = await validate(dto);
      return errors.find((error) => error.property === 'tooljet_database');
    };

    it('rejects a column with an unsupported data_type (text[])', async () => {
      const error = await tjdbError(buildDto('text[]'));
      expect(error?.constraints).toHaveProperty('validateTooljetDatabase');
    });

    // The generic "does not match the expected format" fallback would leave the reason for the
    // likeliest import failure visible only in the server log.
    it('names the offending column path and the allowed types in the message', async () => {
      const error = await tjdbError(buildDto('text[]'));
      expect(error?.constraints?.validateTooljetDatabase).toContain('/schema/columns/0/data_type');
      expect(error?.constraints?.validateTooljetDatabase).toContain('character varying');
    });

    it('accepts a column with a supported data_type', async () => {
      expect(await tjdbError(buildDto('character varying'))).toBeUndefined();
    });
  });
});

/**
 * Export/clone entry id gate.
 *
 * `app` declared a nested array but carried neither `@ValidateNested({ each: true })` nor the
 * `@Type()` class-transformer needs, so each entry's `@IsUUID` never ran. The app ability then
 * dropped id-less entries before `.every()`, and `[].every()` is true — so a body of `[{}]`
 * cleared the export permission check with nothing verified.
 *
 * @group platform
 */
describe('Export/clone app entry id gate', () => {
  // Mirrors main.ts / test/helpers/setup.ts.
  const pipe = new ValidationPipe({ whitelist: true, transform: true });
  const organizationId = uuidv4();
  const appId = uuidv4();

  const through = (metatype: new () => object, body: object) => pipe.transform(body, { type: 'body', metatype });

  describe('ExportResourcesDto', () => {
    it('should reject an app entry with no id', async () => {
      await expect(through(ExportResourcesDto, { organization_id: organizationId, app: [{}] })).rejects.toBeInstanceOf(
        BadRequestException
      );
    });

    it('should reject a partial list where only one app entry carries an id', async () => {
      await expect(
        through(ExportResourcesDto, { organization_id: organizationId, app: [{ id: appId }, {}] })
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('should reject an app entry whose id is not a uuid', async () => {
      await expect(
        through(ExportResourcesDto, { organization_id: organizationId, app: [{ id: 'not-a-uuid' }] })
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('should accept an app entry with a uuid id', async () => {
      await expect(
        through(ExportResourcesDto, { organization_id: organizationId, app: [{ id: appId }] })
      ).resolves.toMatchObject({ app: [{ id: appId }] });
    });

    // A ToolJet Database only export (TooljetDatabase/TableListItem/index.jsx) sends no app key.
    it('should accept a body with no app key at all', async () => {
      await expect(
        through(ExportResourcesDto, { organization_id: organizationId, tooljet_database: [{ table_id: appId }] })
      ).resolves.toMatchObject({ tooljet_database: [{ table_id: appId }] });
    });
  });

  describe('CloneResourcesDto', () => {
    it('should reject an app entry with no id', async () => {
      await expect(
        through(CloneResourcesDto, { organization_id: organizationId, app: [{ name: 'copy' }] })
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    // service.clone() destructures app: [{ id, name }] — a missing list was "undefined is not
    // iterable" (500) for anyone the clone ability let through.
    it('should reject a body with no app list', async () => {
      await expect(through(CloneResourcesDto, { organization_id: organizationId })).rejects.toBeInstanceOf(
        BadRequestException
      );
    });

    it('should reject an empty app list', async () => {
      await expect(through(CloneResourcesDto, { organization_id: organizationId, app: [] })).rejects.toBeInstanceOf(
        BadRequestException
      );
    });

    it('should accept an app entry with a uuid id and a name', async () => {
      await expect(
        through(CloneResourcesDto, { organization_id: organizationId, app: [{ id: appId, name: 'copy' }] })
      ).resolves.toMatchObject({ app: [{ id: appId, name: 'copy' }] });
    });
  });

  // Guards run before ValidationPipe, so the ability sees the raw body and has to refuse on its own.
  describe('FeatureAbilityFactory (runs before the DTO is validated)', () => {
    const builderWhoOwnsTheApp = {
      userPermission: {
        appCreate: true,
        [MODULES.APP]: { editableAppsId: [appId], isAllEditable: false },
      },
    };
    const buildFor = (body: object, appTypes: Record<string, string> = { [appId]: APP_TYPES.FRONT_END }) =>
      buildAbilityViaFactory<FeatureAbility>(
        new FeatureAbilityFactory({} as AbilityService),
        builderWhoOwnsTheApp,
        undefined,
        {
          body,
          tj_export_app_types: appTypes,
        }
      );

    it('should deny export when an app entry carries no id', async () => {
      const ability = await buildFor({ app: [{}] }, {});
      expectFeatures(ability, new App(), { denied: [FEATURE_KEY.APP_RESOURCE_EXPORT] });
    });

    it('should deny export when only one of two app entries carries an id', async () => {
      const ability = await buildFor({ app: [{ id: appId }, {}] });
      expectFeatures(ability, new App(), { denied: [FEATURE_KEY.APP_RESOURCE_EXPORT] });
    });

    it('should allow export of an app the builder can edit', async () => {
      const ability = await buildFor({ app: [{ id: appId }] });
      expectFeatures(ability, new App(), { allowed: [FEATURE_KEY.APP_RESOURCE_EXPORT] });
    });

    // No app key is not a partial app list — it falls through to the tables check below.
    it('should deny a ToolJet Database only export without tjdbCRUD', async () => {
      const ability = await buildFor({ tooljet_database: [{ table_id: appId }] }, {});
      expectFeatures(ability, new App(), { denied: [FEATURE_KEY.APP_RESOURCE_EXPORT] });
    });

    // The ToolJet Database only export must keep working after the id gate.
    it('should allow a ToolJet Database only export when the builder has tjdbCRUD', async () => {
      const ability = await buildAbilityViaFactory<FeatureAbility>(
        new FeatureAbilityFactory({} as AbilityService),
        {
          userPermission: {
            appCreate: true,
            tjdbCRUD: true,
            [MODULES.APP]: { editableAppsId: [], isAllEditable: false },
          },
        },
        undefined,
        { body: { tooljet_database: [{ table_id: appId }] }, tj_export_app_types: {} }
      );
      expectFeatures(ability, new App(), { allowed: [FEATURE_KEY.APP_RESOURCE_EXPORT] });
    });
  });
});
