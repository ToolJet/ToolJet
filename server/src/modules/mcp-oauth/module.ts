import { McpOAuthIdentityService } from './identity.service';
import { LoginConfigsModule } from '@modules/login-configs/module';
import { CustomDomainsModule } from '@modules/custom-domains/module';
import { DynamicModule, Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { McpOAuthThrottleGuard } from './throttle.guard';
import { McpOAuthAccountGuard } from './account.guard';
import { UserRepository } from '@modules/users/repositories/repository';
import { McpOAuthService } from './service';
import { McpOAuthController, McpOAuthMetadataController } from './controller';

/** Shared module registration keeps login/session injection stable; OAuth is enabled per installation at runtime. */
@Global()
@Module({
  imports: [JwtModule.register({})],
  providers: [McpOAuthThrottleGuard, McpOAuthAccountGuard, McpOAuthService, McpOAuthIdentityService, UserRepository],
  controllers: [McpOAuthController, McpOAuthMetadataController],
  exports: [McpOAuthService, McpOAuthIdentityService],
})
export class McpOAuthModule {
  static async register(configs: { IS_GET_CONTEXT: boolean }): Promise<DynamicModule> {
    return {
      module: McpOAuthModule,
      imports: [await LoginConfigsModule.register(configs), await CustomDomainsModule.register(configs)],
    };
  }
}
