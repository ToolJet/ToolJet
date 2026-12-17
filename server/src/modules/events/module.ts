import { DynamicModule } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { SessionModule } from '@modules/session/module';
import { SubModule } from '@modules/app/sub-module';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { SocketAuthService } from './socket-auth.service';

export class EventsModule extends SubModule {
  /** `withGateways` mounts the sockets in get-context mode too (e2e tests load src, not dist). */
  static async register(
    configs?: { IS_GET_CONTEXT: boolean },
    withGateways = !configs?.IS_GET_CONTEXT
  ): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, withGateways);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const providers = [];

    // WebSocket gateways are runtime endpoints — nothing injects them, and each opens Redis
    // subscribers in onModuleInit. They serve no purpose in migration/get-context mode, so skip
    // them there to keep the migration context free of pub/sub connections.
    if (withGateways) {
      const { YjsGateway, NotificationsGateway } = await this.getProviders(configs, 'events', [
        'yjs.gateway',
        'notifications.gateway',
      ]);
      // The session util class differs per edition, so the socket gate is built from whichever one is registered.
      const { SessionUtilService } = await this.getProviders(configs, 'session', ['util.service']);

      providers.push(
        {
          provide: SocketAuthService,
          useFactory: (
            sessionUtilService,
            abilityService: AbilityService,
            dataSource: DataSource,
            config: ConfigService
          ) => new SocketAuthService(sessionUtilService, abilityService, dataSource, config),
          inject: [SessionUtilService, AbilityService, DataSource, ConfigService],
        },
        YjsGateway,
        NotificationsGateway
      );
    }

    return this.cacheModule(cacheKey, {
      module: EventsModule,
      imports: [await SessionModule.register(configs)],
      providers,
    });
  }
}
