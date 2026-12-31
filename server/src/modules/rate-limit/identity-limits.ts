import type { ConfigService } from '@nestjs/config';

const MINUTE_MS = 60_000;
// The in-memory fallback schedules Node timers with a signed 32-bit delay.
const MAX_MINUTES = Math.floor(2_147_483_647 / MINUTE_MS);

type Defaults = { minutes: number; perIp: number; perAccount?: number };

export function getIdentityLimits(config: ConfigService) {
  function policy(group: string, defaults: Defaults) {
    function read(suffix: string, fallback: number, max = Number.MAX_SAFE_INTEGER): number {
      const value = config.get<string>(`AUTH_RATE_LIMIT_${group}_${suffix}`)?.trim();
      if (!value || !/^\d+$/.test(value)) return fallback;
      const count = Number(value);
      return count > 0 && count <= max ? count : fallback;
    }

    return {
      perIp: read('PER_IP', defaults.perIp),
      perAccount: defaults.perAccount ? read('PER_ACCOUNT', defaults.perAccount) : 0,
      windowMs: read('WINDOW_MINUTES', defaults.minutes, MAX_MINUTES) * MINUTE_MS,
      cooldownMs: read('COOLDOWN_MINUTES', defaults.minutes, MAX_MINUTES) * MINUTE_MS,
    };
  }

  return {
    login: policy('LOGIN', { minutes: 5, perIp: 100, perAccount: 10 }),
    resetMail: policy('RESET_EMAIL', { minutes: 15, perIp: 30, perAccount: 3 }),
    inviteMail: policy('INVITE_EMAIL', { minutes: 15, perIp: 30, perAccount: 3 }),
    resetLink: policy('RESET_LINK', { minutes: 5, perIp: 60 }),
    inviteLink: policy('INVITE_LINK', { minutes: 5, perIp: 120 }),
    adminInvite: policy('ADMIN_INVITE', { minutes: 5, perIp: 120, perAccount: 60 }),
  };
}
