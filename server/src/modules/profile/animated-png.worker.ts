import { parentPort } from 'node:worker_threads';
import { normalizeAnimatedPng } from './animated-png';
import { AvatarUploadError, AvatarUploadErrorCode } from './avatar-upload-error';

export type AnimatedPngResult =
  | { kind: 'success'; data: Uint8Array }
  | { kind: 'invalid'; code: AvatarUploadErrorCode };

parentPort.on('message', (input: Uint8Array) => {
  try {
    const normalized = normalizeAnimatedPng(Buffer.from(input));
    if (!normalized) throw new AvatarUploadError('AVATAR_INVALID_IMAGE');

    const data = Uint8Array.from(normalized);
    parentPort.postMessage({ kind: 'success', data } satisfies AnimatedPngResult, [data.buffer]);
  } catch (error) {
    const code = error instanceof AvatarUploadError ? error.code : 'AVATAR_INVALID_IMAGE';
    parentPort.postMessage({ kind: 'invalid', code } satisfies AnimatedPngResult);
  }
});
