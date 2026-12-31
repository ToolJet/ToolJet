import {
  applyDecorators,
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import { Request, Response } from 'express';
import * as ipaddr from 'ipaddr.js';
import * as proxyaddr from 'proxy-addr';
import { RedisThrottlerStorage } from './redis-throttler-storage';

// Sending mail and redeeming a link have separate budgets. A full mailbox
// budget must never prevent a user from completing recovery.
const budgets = {
  login: { minutes: 5, address: 100, account: 10 },
  resetMail: { minutes: 15, address: 30, account: 3 },
  inviteMail: { minutes: 15, address: 30, account: 3 },
  resetLink: { minutes: 5, address: 60, account: 0 },
  inviteLink: { minutes: 5, address: 120, account: 0 },
  adminInvite: { minutes: 5, address: 120, account: 60 },
};
type Purpose = keyof typeof budgets;
const purposeKey = Symbol('identityRateLimit');

export function IdentityLimit(purpose: Purpose) {
  return applyDecorators(SetMetadata(purposeKey, purpose), UseGuards(IdentityRateGuard));
}

@Injectable()
export class IdentityRateGuard implements CanActivate {
  private readonly trust: (address: string) => boolean;

  constructor(
    private readonly storage: RedisThrottlerStorage,
    config: ConfigService
  ) {
    const proxies = (config.get<string>('AUTH_TRUSTED_PROXIES') || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    this.trust = proxies.length ? proxyaddr.compile(proxies) : () => false;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const purpose: Purpose = Reflect.getMetadata(purposeKey, context.getHandler());
    const { minutes, address, account } = budgets[purpose];
    const http = context.switchToHttp();
    const request = http.getRequest<Request & { user?: { id: string } }>();
    const response = http.getResponse<Response>();
    const ip = ipaddr.process(proxyaddr(request, this.trust));
    // Group IPv6 privacy addresses in the same /64.
    const peer = ip.kind() === 'ipv4' ? ip.toString() : (ip as ipaddr.IPv6).parts.slice(0, 4).join(':');
    const window = minutes * 60000;
    const check = async (kind: string, value: string, limit: number) => {
      const key = createHash('sha256').update(value).digest('hex');
      const hit = await this.storage.increment(`auth:${purpose}:${kind}:${key}`, window, limit, window, 'identity');
      if (hit.isBlocked) {
        const seconds = Math.max(1, hit.timeToBlockExpire);
        response.setHeader('Retry-After', String(seconds));
        const hint = purpose === 'resetMail' ? ' You can still use the latest valid link in your inbox.' : '';
        throw new HttpException(
          `Too many requests. Try again in ${seconds} seconds.${hint}`,
          HttpStatus.TOO_MANY_REQUESTS
        );
      }
    };

    await check('ip', peer, address);
    const email = request.body?.email;
    const identity =
      purpose === 'adminInvite' ? request.user?.id : typeof email === 'string' ? email.trim().toLowerCase() : null;
    if (account && identity) await check('account', identity, account);
    return true;
  }
}
