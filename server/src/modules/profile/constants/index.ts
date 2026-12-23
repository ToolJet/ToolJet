export const MAX_AVATAR_FILE_SIZE = 1024 * 1024 * 2; // 2MB
export const MAX_AVATAR_FRAME_PIXELS = 16_000_000;
export const MAX_AVATAR_TOTAL_PIXELS = 32_000_000;
export const MAX_AVATAR_FRAMES = 120;
export const MAX_NORMALIZED_AVATAR_SIZE = 8 * 1024 * 1024;

export enum FEATURE_KEY {
  GET = 'get',
  UPDATE = 'update',
  UPDATE_AVATAR = 'update_avatar',
  UPDATE_PASSWORD = 'update_password',
  UPDATE_PREFERENCES = 'update_preferences',
  MFA_SETUP = 'mfa_setup',
  MFA_CONFIRM = 'mfa_confirm',
  MFA_DISABLE = 'mfa_disable',
}
