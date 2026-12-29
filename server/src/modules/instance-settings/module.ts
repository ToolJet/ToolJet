import { getTooljetEdition } from '@helpers/utils.helper';
import { EncryptionModule } from '@modules/encryption/module';
import { DynamicModule } from '@nestjs/common';
import { FeatureAbilityFactory } from './ability';
import { OrganizationRepository } from '@modules/organizations/repository';
import { SubModule } from '@modules/app/sub-module';

export class InstanceSettingsModule extends SubModule {
  static async register(configs: { IS_GET_CONTEXT: boolean }, isMainImport?: boolean): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const { InstanceSettingsService, InstanceSettingsUtilService, InstanceSettingsController } =
      await this.getProviders(configs, 'instance-settings', ['service', 'controller', 'util.service']);

    const relayProviders = [];
    if (isMainImport && !configs.IS_GET_CONTEXT && getTooljetEdition() === 'ee') {
      const { PrivateMcpConnector } = await this.getProviders(configs, 'instance-settings', ['private-mcp-connector']);
      relayProviders.push({ provide: 'PRIVATE_MCP_CONNECTOR', useClass: PrivateMcpConnector });
    }

    return this.cacheModule(cacheKey, {
      module: InstanceSettingsModule,
      imports: [await EncryptionModule.register(configs)],
      controllers: isMainImport ? [InstanceSettingsController] : [],
      providers: [
        InstanceSettingsUtilService,
        InstanceSettingsService,
        FeatureAbilityFactory,
        OrganizationRepository,
        ...relayProviders,
      ],
      exports: [InstanceSettingsUtilService],
    });
  }
}
